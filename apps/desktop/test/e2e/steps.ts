import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Session } from "./webdriver.ts";

/**
 * The steps the desktop end-to-end test is written in (#246): what a person does in the window,
 * as scripts run in the webview. Test code only.
 */

export const NAME = "Synthetic NC engagement e2e";
export const PASSPHRASE = "synthetic e2e passphrase only";
/** The model name typed into the engine's questions: the one the synthetic server lists. */
export const MODEL = "synthetic-model";

const ROOT = join(import.meta.dir, "..", "..", "..", "..");
export const PACK = join(ROOT, "packages", "eval", "fixtures", "pack", "policies");
/** The synthetic pack's ZIP upload, added by typed path (#257). */
export const PACK_ZIP = join(
  ROOT,
  "packages",
  "eval",
  "fixtures",
  "pack",
  "archives",
  "client-upload-2026-10.zip",
);
const AXE = readFileSync(join(ROOT, "node_modules", "axe-core", "axe.min.js"), "utf8");

/** The headings the app gives a failed action (kit/errors.ts). */
const FAILED = ["Check this and try again", "Refused for security", "Something went wrong"];

/**
 * Starts the synthetic model server (packages/llm's test support) as its own process, on
 * 127.0.0.1 only, and returns its base URL and a way to stop it.
 */
export async function startModelServer(): Promise<{ baseUrl: string; stop: () => void }> {
  const child = Bun.spawn(["bun", join(ROOT, "packages", "llm", "test", "synthetic-server.ts")], {
    stdout: "pipe",
    stderr: "inherit",
  });
  const reader = child.stdout.getReader();
  let text = "";
  while (!text.includes("\n")) {
    const { value, done } = await reader.read();
    if (done) throw new Error("the synthetic model server ended before it started");
    text += new TextDecoder().decode(value);
  }
  reader.releaseLock();
  return { baseUrl: text.trim(), stop: () => child.kill() };
}

/** Clicks the first enabled button inside `scope` whose text has `words`. */
export const click = (app: Session, words: string, scope = "body") =>
  app.until<boolean>(
    "const b = [...document.querySelectorAll(arguments[1] + ' button')].find((x) => x.textContent.includes(arguments[0]) && !x.disabled); if (b) b.click(); return !!b;",
    30_000,
    words,
    scope,
  );

/** Opens a screen from the sidebar. */
export const go = (app: Session, screen: string) =>
  app.until<boolean>(
    "const b = [...document.querySelectorAll('.nav-item')].find((x) => x.textContent.startsWith(arguments[0]) && !x.disabled); if (b) b.click(); return !!b;",
    20_000,
    screen,
  );

/** Fills the field whose label starts with `label` inside `scope`: text, choice or tick. */
export const fill = (app: Session, label: string, value: string | boolean, scope = "body") =>
  app.until<boolean>(
    `const l = [...document.querySelectorAll(arguments[2] + ' label')].find((x) => x.textContent.trim().startsWith(arguments[0]));
     const f = l && (l.htmlFor ? document.getElementById(l.htmlFor) : l.querySelector('input'));
     if (!f) return false;
     if (f.type === 'checkbox') { if (f.checked !== arguments[1]) f.click(); return true; }
     const proto = f instanceof HTMLSelectElement ? HTMLSelectElement.prototype : f instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
     Object.getOwnPropertyDescriptor(proto, 'value').set.call(f, arguments[1]);
     f.dispatchEvent(new Event(f instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
     return true;`,
    20_000,
    label,
    value,
    scope,
  );

export const PROMPT = "dialog[open][data-kind=prompt]";

/** A condition for `answerPrompts`: the window's text shows `text`. */
export const shows = (text: string) => `document.body.innerText.includes(${JSON.stringify(text)})`;

/** A condition for `answerPrompts`: a palette run's result dialog is up. */
const RESULT_UP =
  "[...document.querySelectorAll('dialog[open]:not([data-kind])')].some((d) => [...d.querySelectorAll(':scope > button')].some((b) => b.textContent.trim() === 'Close'))";

/** Answers whatever the engine asks until `done` (a script condition) holds: its default, the
 * passphrase, or a name. */
export async function answerPrompts(app: Session, done: string, ms = 120_000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const state = await app.until<string>(
      `const d = document.querySelector(arguments[0]); if (d) return d.querySelector('input[type=password]') ? 'password' : 'other'; return (${done}) ? 'done' : '';`,
      ms,
      PROMPT,
    );
    if (state === "done") return;
    if (state === "password") await app.type(`${PROMPT} input[type=password]`, PASSPHRASE);
    await app.run(
      "const d = document.querySelector(arguments[0]); const i = d.querySelector('input[type=text]'); if (i && i.value === '') { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, arguments[1]); i.dispatchEvent(new Event('input', { bubbles: true })); } const b = d.querySelector('button[type=submit]') || d.querySelector('button'); b.click();",
      PROMPT,
      MODEL,
    );
    await Bun.sleep(500);
  }
  throw new Error(`still asking before: ${done}`);
}

/** Fails with the dialog's words if a run ended in one of the app's error headings. */
function succeeded(text: string): string {
  const failed = FAILED.find((heading) => text.includes(heading));
  if (failed !== undefined) throw new Error(`the action failed:\n${text}`);
  return text;
}

/** Finds an action in the command palette (Ctrl-K) by its title, fills its form and runs it. */
async function choose(
  app: Session,
  title: string,
  fields: Readonly<Record<string, string | boolean>>,
): Promise<void> {
  await app.run("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));");
  await app.type("dialog[open] .palette-input", title);
  await app.until<boolean>(
    "const b = [...document.querySelectorAll('dialog[open] .palette-item')].find((x) => x.textContent.includes(arguments[0])); if (b) b.click(); return !!b;",
    20_000,
    title,
  );
  for (const [label, value] of Object.entries(fields))
    await fill(app, label, value, "dialog[open]");
  await Bun.sleep(300);
  await app.run("document.querySelector('dialog[open] form button[type=submit]')?.click();");
}

/**
 * Runs an action from the command palette, as a person does, and answers the engine's questions;
 * returns what the result dialog says, and closes it.
 */
export async function fromPalette(
  app: Session,
  title: string,
  fields: Readonly<Record<string, string | boolean>> = {},
): Promise<string> {
  await choose(app, title, fields);
  await answerPrompts(app, RESULT_UP, 180_000);
  const text = await app.run<string>("return document.querySelector('dialog[open]').innerText");
  await click(app, "Close", "dialog[open]");
  return succeeded(text);
}

/**
 * Runs background work from the command palette (#302): its end is a notice, by its whole title,
 * and its result waits on `at`, a screen and, where the screen has them, a tab. Returns the result.
 */
export async function inBackground(
  app: Session,
  title: string,
  at: { readonly screen: string; readonly tab?: string },
  fields: Readonly<Record<string, string | boolean>> = {},
): Promise<string> {
  await choose(app, title, fields);
  await answerPrompts(app, shows(`"${title}" has `), 180_000);
  await go(app, at.screen);
  if (at.tab !== undefined) await click(app, at.tab, ".switcher");
  // The CLI's text is folded, so its words are read whether shown or not.
  const text = await app.until<string>(
    "const r = document.querySelector('.panel-result'); return r ? r.textContent : '';",
    30_000,
  );
  await app.until(`return ${shows(`"${title}" has finished.`)}`, 5_000);
  return succeeded(text);
}

/** axe-core in the real webview: the serious or critical WCAG 2.2 AA problems on screen. */
export async function axe(app: Session): Promise<string[]> {
  await app.run(`${AXE}\nreturn true;`);
  const result = await app.run<{ violations: { id: string; impact: string }[] }>(
    "return axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }).then((r) => ({ violations: r.violations.map((v) => ({ id: v.id, impact: v.impact })) }));",
  );
  return result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => v.id);
}

/** Every file under `dir` that holds `text` in clear. */
export function filesHolding(dir: string, text: string): string[] {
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

/**
 * Waits for the setup page to ask `question` (its own words, drawn in the page, #260), then
 * presses the first of its buttons with `button`. Waiting first keeps a step's button from being
 * pressed twice.
 */
export async function setupAnswer(app: Session, question: string, button = "Continue") {
  await setupShows(app, question);
  await click(app, button, ".setup-page");
}

/** Waits until the setup page shows `question`, with no dialog over it. */
export async function setupShows(app: Session, question: string) {
  await app.until<boolean>(
    "const p = document.querySelector('.setup-page'); return !!p && p.innerText.includes(arguments[0]) && !document.querySelector('dialog[open]');",
    90_000,
    question,
  );
}
