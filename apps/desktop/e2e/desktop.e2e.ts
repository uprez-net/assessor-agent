import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { type Session, startApp } from "./webdriver.ts";

/**
 * The desktop app end to end (#246), on the synthetic evidence pack only: first run, a new NC
 * engagement through the wizard and the engine's own questions, ingest through the palette,
 * search, lock; axe-core on each screen; then the app's data folder and the webview's own storage
 * are searched for client text and secrets. Run by the CI `desktop-e2e` job under tauri-driver:
 *   AA_E2E_APP=<app> AA_DESKTOP_SIDECAR=<aa> bun test ./apps/desktop/e2e/desktop.e2e.ts
 */

const APP = process.env.AA_E2E_APP ?? "";
const PACK = join(
  import.meta.dir,
  "..",
  "..",
  "..",
  "packages",
  "eval",
  "fixtures",
  "pack",
  "policies",
);
const NAME = "Synthetic NC engagement e2e";
const PASSPHRASE = "synthetic e2e passphrase only";
const AXE = readFileSync(
  join(import.meta.dir, "..", "..", "..", "node_modules", "axe-core", "axe.min.js"),
  "utf8",
);

/** Clicks the first button whose text has `words`. */
const click = (app: Session, words: string) =>
  app.until<boolean>(
    "const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes(arguments[0]) && !x.disabled); if (b) b.click(); return !!b;",
    20_000,
    words,
  );

const PROMPT = "dialog[open][data-kind=prompt]";

/** Answers whatever the engine asks: its own default, the passphrase, or a model name. */
async function answerPrompts(app: Session, until: string): Promise<void> {
  for (let turn = 0; turn < 20; turn++) {
    const state = await app.until<string>(
      "const d = document.querySelector(arguments[1]); if (d) return d.querySelector('input[type=password]') ? 'password' : 'other'; return document.body.innerText.includes(arguments[0]) ? 'done' : '';",
      60_000,
      until,
      PROMPT,
    );
    if (state === "done") return;
    if (state === "password") await app.type(`${PROMPT} input[type=password]`, PASSPHRASE);
    await app.run(
      "const d = document.querySelector(arguments[0]); const i = d.querySelector('input[type=text]'); if (i && i.value === '') { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'synthetic-model'); i.dispatchEvent(new Event('input', { bubbles: true })); } const b = d.querySelector('button[type=submit]') || d.querySelector('button'); b.click();",
      PROMPT,
    );
    await Bun.sleep(500);
  }
  throw new Error(`still asking before: ${until}`);
}

/** axe-core in the real webview: no serious or critical WCAG 2.2 AA problems. */
async function axe(app: Session): Promise<string[]> {
  await app.run(`${AXE}\nreturn true;`);
  const result = await app.run<{ violations: { id: string; impact: string }[] }>(
    "return axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }).then((r) => ({ violations: r.violations.map((v) => ({ id: v.id, impact: v.impact })) }));",
  );
  return result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => v.id);
}

/** Every file under `dir` that holds `text` in clear. */
function filesHolding(dir: string, text: string): string[] {
  const found: string[] = [];
  const walk = (at: string) => {
    for (const name of readdirSync(at)) {
      const path = join(at, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (readFileSync(path).includes(Buffer.from(text))) found.push(path);
    }
  };
  walk(dir);
  return found;
}

describe.skipIf(APP === "")("the desktop app, end to end", () => {
  const dataDir = mkdtempSync(join(tmpdir(), "aa-e2e-data-"));
  let app: Session;
  beforeAll(async () => {
    app = await startApp(APP, ["--data-dir", dataDir]);
  });
  afterAll(async () => {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  });

  test("first run shows setup, accessible, and can be skipped", async () => {
    await app.until("return document.body.innerText.includes('First-run setup')");
    expect(await axe(app)).toEqual([]);
    await click(app, "Skip for now");
    await app.until("return document.body.innerText.includes('Create your first engagement')");
    expect(await axe(app)).toEqual([]);
  });

  test("a new NC engagement through the wizard, opened", async () => {
    await click(app, "Create your first engagement");
    await app.type("dialog[open] input", NAME);
    await app.run(
      "const s = document.querySelectorAll('dialog[open] select')[0]; s.value = 'NC'; s.dispatchEvent(new Event('change', { bubbles: true }));",
    );
    await app.type("dialog[open] input[placeholder^='http']", "http://127.0.0.1:9/v1");
    await app.run(
      "const s = document.querySelectorAll('dialog[open] select')[1]; s.value = 'llama-cpp'; s.dispatchEvent(new Event('change', { bubbles: true }));",
    );
    const secrets = await app.run<number>(
      "return document.querySelectorAll('dialog[open] input[type=password]').length",
    );
    expect(secrets).toBe(2);
    await app.type("dialog[open] input[type=password]", PASSPHRASE);
    await app.type("dialog[open] input[type=password]", PASSPHRASE, 1);
    await click(app, "Create the engagement");
    await answerPrompts(app, "Store the recovery code now");
    await app.run(
      "const c = document.querySelector('dialog[open] input[type=checkbox]'); c.click();",
    );
    await click(app, "Continue");
    await answerPrompts(app, NAME);
    expect(await app.run<string>("return document.querySelector('.header').innerText")).toContain(
      "NC",
    );
  });

  test("evidence is ingested through the palette, then found by search", async () => {
    await app.run(
      "window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));",
    );
    await app.type("dialog[open] .palette-input", "ingest");
    await app.run("document.querySelector('dialog[open] .palette-item').click();");
    await app.type("dialog[open] input", PACK);
    await click(app, "Run");
    await answerPrompts(app, "Close");
    await click(app, "Close");
    await app.run(
      "[...document.querySelectorAll('.nav-item')].find((b) => b.textContent.startsWith('Evidence')).click();",
    );
    await app.until("return document.querySelectorAll('.grid tbody tr').length > 0", 60_000);
    expect(await axe(app)).toEqual([]);
    await app.run(
      "[...document.querySelectorAll('.nav-item')].find((b) => b.textContent.startsWith('Ask')).click();",
    );
    await click(app, "Search");
    await app.type("form input", "backup");
    await app.run("document.querySelector('.panel form button[type=submit]').click();");
    const hits = await app.until<string>(
      "const t = document.querySelector(\"[aria-label='Search hits']\"); return t && t.querySelectorAll('tbody tr').length > 0 ? t.innerText : '';",
      60_000,
    );
    expect(hits.toLowerCase()).toContain("backup");
  });

  test("lock clears the views; nothing of the client is left in clear", async () => {
    await click(app, "Lock");
    await app.until("return document.body.innerText.includes('No engagement open')");
    expect(await app.run<string>("return document.body.innerText")).not.toContain(NAME);
    for (const secret of [NAME, PASSPHRASE]) expect(filesHolding(dataDir, secret)).toEqual([]);
    const webview = join(
      process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"),
      "net.uprez.assessor-agent",
    );
    if (existsSync(webview))
      for (const secret of [NAME, PASSPHRASE]) expect(filesHolding(webview, secret)).toEqual([]);
    const storage = await app.run<string>("return JSON.stringify(localStorage)");
    expect(storage).not.toContain(NAME);
    expect(storage).not.toContain(PASSPHRASE);
  });
});
