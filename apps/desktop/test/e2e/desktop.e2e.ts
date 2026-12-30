import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { ModelProvider } from "@aa/core";
import {
  answerPrompts,
  axe,
  click,
  filesHolding,
  fill,
  fromPalette,
  go,
  inBackground,
  NAME,
  PACK,
  PACK_ZIP,
  PASSPHRASE,
  setupAnswer,
  setupShows,
  shows,
  startModelServer,
} from "./steps.ts";
import { type Session, startApp } from "./webdriver.ts";

/**
 * The desktop app end to end (#246), on the synthetic evidence pack and a synthetic model server
 * on 127.0.0.1 only: first run; a new NC engagement through the wizard and the engine's own
 * questions; ingest; search; ask; controls, map and gaps; review with details; an RFI raised and
 * closed; export, seal, seal verify and audit verify; lock; destroy. axe-core checks the main
 * screens, and after the lock the data folder and the webview's own storage are searched for the
 * engagement name and passphrase in clear. Run by the CI `desktop-e2e` job under tauri-driver:
 *   AA_E2E_APP=<app> AA_DESKTOP_SIDECAR=<aa> bun test ./apps/desktop/test/e2e/desktop.e2e.ts
 */

const APP = process.env.AA_E2E_APP ?? "";

describe.skipIf(APP === "")("the desktop app, end to end", () => {
  const dataDir = mkdtempSync(join(tmpdir(), "aa-e2e-data-"));
  const outDir = mkdtempSync(join(tmpdir(), "aa-e2e-out-"));
  let server: { baseUrl: string; stop: () => void };
  let app: Session;
  let control = "";
  beforeAll(async () => {
    server = await startModelServer();
    app = await startApp(APP, ["--data-dir", dataDir]);
  });
  afterAll(async () => {
    await app?.close();
    server?.stop();
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(outDir, { recursive: true, force: true });
  });

  test("first run shows setup, accessible, and can be skipped", async () => {
    await app.until(`return ${shows("First-run setup")}`);
    expect(await axe(app)).toEqual([]);
    await click(app, "Skip for now");
    await app.until(`return ${shows("Create your first engagement")}`);
    expect(await axe(app)).toEqual([]);
  });

  test("setup runs in its own pane with a local server, then a hosted card (#260)", async () => {
    await go(app, "Settings");
    await click(app, "Run setup again");
    await click(app, "Start setup", ".setup");
    await setupAnswer(app, "Start setup");
    await app.until("return document.querySelector('[data-provider=llama-cpp]') !== null", 30_000);
    // Setup offers a card for every provider (#260, #263).
    expect(
      await app.run<number>("return document.querySelectorAll('[data-provider]').length"),
    ).toBe(ModelProvider.options.length);
    expect(await axe(app)).toEqual([]);
    await setupAnswer(app, "Hosted services, NC engagements only");
    await fill(app, "Base URL of the server", server.baseUrl, ".setup-page");
    await click(app, "Continue", ".setup-page");
    // The server's finding shows with the move after it; the next question is the models step's.
    await setupShows(app, "Model server checked");
    expect(
      await app.run<string>("return document.querySelector('.setup-page').innerText"),
    ).toContain("Passed");
    expect(await axe(app)).toEqual([]);
    await click(app, "Continue", ".setup-page");
    await setupAnswer(app, "Chat model (");
    await setupAnswer(app, "Embeddings model (");
    await setupAnswer(app, "Models chosen");
    await setupAnswer(app, "Keychain checked");
    await setupAnswer(app, "Installation checked");
    await setupAnswer(app, "Setup is done", "Finish");
    await click(app, "Run setup again", ".setup-page");

    await setupAnswer(app, "Start setup");
    await app.until(
      "return document.querySelector('[data-provider=gemini] input') !== null",
      30_000,
    );
    await app.run("document.querySelector('[data-provider=gemini] input').click();");
    await setupAnswer(app, "Hosted services, NC engagements only");
    await setupShows(app, "Model server checked");
    expect(
      await app.run<string>("return document.querySelector('.setup-page').innerText"),
    ).toContain("Not contacted");
    await click(app, "Continue", ".setup-page");
    await setupAnswer(app, "Chat model (leave empty");
    await setupAnswer(app, "Embeddings model (leave empty");
    await setupAnswer(app, "Models chosen");
    await setupAnswer(app, "Keychain checked");
    await setupAnswer(app, "Installation checked");
    expect(await axe(app)).toEqual([]);
    await setupAnswer(app, "Setup is done", "Create your first engagement");
    await app.until("return document.querySelector('dialog[open]') !== null", 30_000);
    expect(
      await app.run<string>(
        "return [...document.querySelectorAll('dialog[open] select')].map((s) => s.value).join('|')",
      ),
    ).toContain("gemini");
    await app.until(`return ${shows("so no address is needed")}`);
    await click(app, "Cancel", "dialog[open]");
    await app.until("return document.querySelector('dialog[open]') === null");
  });

  test("a hosted provider in the wizard asks for no address (#256)", async () => {
    await click(app, "Create your first engagement");
    const form = "dialog[open]";
    await fill(app, "System classification", "NC", form);
    await fill(app, "Chat provider", "gemini", form);
    await app.until(`return ${shows("so no address is needed")}`);
    const labels = await app.run<string>(
      "return [...document.querySelectorAll('dialog[open] label')].map((l) => l.textContent).join('|')",
    );
    expect(labels).not.toContain("Local model server address");
    expect(labels).not.toContain("Provider base URL");
    expect(labels).not.toContain("Model server base URL");
    expect(await axe(app)).toEqual([]);
    await click(app, "Cancel", form);
    await app.until("return document.querySelector('dialog[open]') === null");
  });

  test("a new NC engagement through the wizard, opened", async () => {
    await click(app, "Create your first engagement");
    const form = "dialog[open]";
    await fill(app, "Engagement name", NAME, form);
    await fill(app, "System classification", "NC", form);
    await fill(app, "Chat provider", "llama-cpp", form);
    await fill(app, "Local model server address", server.baseUrl, form);
    expect(
      await app.run<number>(
        "return document.querySelectorAll('dialog[open] input[type=password]').length",
      ),
    ).toBe(2);
    await app.type("dialog[open] input[type=password]", PASSPHRASE);
    await app.type("dialog[open] input[type=password]", PASSPHRASE, 1);
    await click(app, "Create the engagement", form);
    await answerPrompts(app, shows("Store the recovery code now"));
    await app.run("document.querySelector('dialog[open] input[type=checkbox]').click();");
    await click(app, "Continue", form);
    await answerPrompts(app, "document.querySelector('.header-title') !== null");
    expect(await app.run<string>("return document.querySelector('.header').innerText")).toContain(
      "NC",
    );
  });

  test("the steps of an assessment are under Help, and lead to their screens (#304)", async () => {
    await go(app, "System");
    await click(app, "An assessment, step by step", "[aria-label='Help']");
    await app.until(`return ${shows("Map the controls and find the gaps")}`);
    expect(await axe(app)).toEqual([]);
    await click(app, "Go to Evidence", "dialog[open]");
    await app.until("return document.querySelector('dialog[open]') === null;");
    expect(await app.run<string>("return document.querySelector('#screen-title').innerText")).toBe(
      "Evidence",
    );
  });

  test("evidence is ingested, listed, searched and asked about", async () => {
    const evidence = { screen: "Evidence" };
    expect(
      await inBackground(app, "Ingest evidence", evidence, { "Folder or file": PACK }),
    ).toContain("Added 1 of 1 path.");
    await app.until("return document.querySelectorAll('.data-grid tbody tr').length > 0", 60_000);
    expect(await axe(app)).toEqual([]);

    await go(app, "Ask");
    await click(app, "Search", ".switcher");
    await fill(app, "Words to find", "backup", ".panel");
    await app.run("document.querySelector('.panel form button[type=submit]').click();");
    const hits = await app.until<string>(
      "const t = document.querySelector(\"[aria-label='Search hits']\"); return t && t.querySelectorAll('tbody tr').length > 0 ? t.innerText : '';",
      60_000,
    );
    expect(hits.toLowerCase()).toContain("backup");

    await click(app, "Ask", ".switcher");
    await app.type(".composer textarea", "How are backups protected?");
    await app.run("document.querySelector('.composer button[type=submit]').click();");
    const answer = await app.until<string>(
      "const a = document.querySelector('.turn-answer'); return a ? a.closest('.turn').innerText : '';",
      120_000,
    );
    expect(answer).toContain("The synthetic evidence answers the question.");
    expect(await axe(app)).toEqual([]);
  });

  test("evidence is added by typed path, a ZIP archive included (#257)", async () => {
    await go(app, "Evidence");
    await app.type(".ingest-paths textarea", `"${PACK_ZIP}"`);
    await click(app, "Add", ".ingest-paths");
    await app.until(`return ${shows("ZIP archive")}`, 30_000);
    expect(await axe(app)).toEqual([]);
    await click(app, "Add the evidence", ".panel");
    await app.until(`return ${shows("Added 1 of 1 path.")}`, 120_000);
    expect(await axe(app)).toEqual([]);
  });

  test("controls in scope, a mapped proposal and the gaps", async () => {
    const listed = await fromPalette(app, "Controls: list those in scope", {
      Classification: "NC",
    });
    control = /ISM-\d{4}/.exec(listed)?.[0] ?? "";
    expect(control).not.toBe("");
    const map = { screen: "Analysis", tab: "Map" };
    expect(
      await inBackground(app, "Map evidence to controls", map, { Controls: control }),
    ).toContain(control);
    const gaps = { screen: "Analysis", tab: "Gaps" };
    expect(
      await inBackground(app, "Find gaps and draft requests", gaps, { "Rules only": true }),
    ).not.toBe("");
  });

  test("the proposal is accepted on the review screen, with its details recorded", async () => {
    await go(app, "Review");
    await click(app, "Open the review queue");
    await answerPrompts(app, "document.querySelector('.review-body') !== null");
    expect(await axe(app)).toEqual([]);
    await click(app, "Accept", ".review-body");
    const asked = await app.until<string>(
      "if (document.querySelector('#review-reason')) return 'reason'; const m = document.querySelector('.review-message'); return m && m.textContent.includes('accepted') ? 'saved' : '';",
      60_000,
    );
    if (asked === "reason") {
      await app.type("#review-reason", "The synthetic policy says so.");
      await click(app, "Save the decision", ".review-body");
    }
    await app.until(`return ${shows(`${control}: accepted`)}`, 60_000);
    await click(app, "Details", ".review-body");
    for (let step = 0; step < 12; step++) {
      const at = await app.until<string>(
        "const p = document.querySelector('.decision'); if (!p) return 'done'; if (p.querySelector('#review-detail')) return 'text'; if (p.querySelector('input[name=responsibility]')) return 'who'; if (p.querySelector('input[type=checkbox]')) return 'methods'; return 'other';",
        30_000,
      );
      if (at === "done") break;
      if (at === "text") await app.type("#review-detail", "Synthetic detail.");
      if (at === "who")
        await app.run(
          "document.querySelectorAll('.decision input[name=responsibility]')[1].click();",
        );
      if (at === "methods")
        await app.run("document.querySelector('.decision input[type=checkbox]').click();");
      await click(app, "Next", ".decision");
    }
    await app.until(`return ${shows(`${control}: details recorded`)}`, 60_000);
    await click(app, "Close review");
  });

  test("an RFI is raised and closed", async () => {
    expect(
      await fromPalette(app, "Requests: raise one", {
        Request: "Please send the backup register.",
      }),
    ).toContain("RFI-");
    const closed = await fromPalette(app, "Requests: close one", {
      "Request number": "RFI-001",
      "Answer, if not recorded yet": "Synthetic answer.",
    });
    expect(closed).toContain("RFI-001");
  });

  test("export, seal, seal verify and audit verify", async () => {
    const exported = join(outDir, "export");
    const pack = join(outDir, "pack");
    await fromPalette(app, "Export the controls matrix and report draft", {
      "Export the decided controls though some are undecided": true,
      "Also write in clear to": exported,
    });
    expect(readdirSync(exported).length).toBeGreaterThan(0);
    await fromPalette(app, "Seal the engagement into a signed pack", {
      "New folder for the pack": pack,
    });
    expect(existsSync(join(pack, "manifest.json"))).toBe(true);
    expect(
      await fromPalette(app, "Check a sealed pack offline", { "The pack's folder": pack }),
    ).not.toBe("");
    expect(await fromPalette(app, "Check the audit log")).not.toBe("");
  });

  test("lock clears the views; nothing of the client is left in clear", async () => {
    await click(app, "Lock", ".header");
    await app.until(`return ${shows("No engagement open")}`);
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

  test("the engagement is destroyed for good", async () => {
    await go(app, "Home");
    await app.run(
      "document.querySelector(\"[aria-label='Engagements'] tbody td\").dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));",
    );
    await answerPrompts(app, "document.querySelector('.header-title') !== null");
    await click(app, "Destroy…");
    const dialog = "dialog[open]";
    await fill(app, "Type the engagement's name", NAME, dialog);
    await app.type(`${dialog} input[type=password]`, PASSPHRASE);
    await click(app, "Destroy for good", dialog);
    await answerPrompts(app, shows("No engagements yet"), 60_000);
  });
});
