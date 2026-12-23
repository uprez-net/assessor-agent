import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const TAURI = join(import.meta.dir, "..", "src-tauri");
const read = (path: string) => readFileSync(join(TAURI, path), "utf8");
const json = (path: string) => JSON.parse(read(path)) as Record<string, unknown>;

/** Decision 0010, Security model: what the shell may do, checked against its own files. */
describe("the desktop shell's hardening", () => {
  test("the capability file grants exactly the sidecar, file and folder dialogs and reveal in folder", () => {
    const capability = json("capabilities/main.json");
    expect(capability.windows).toEqual(["main"]);
    expect([...(capability.permissions as string[])].sort()).toEqual(
      [
        "allow-sidecar",
        "core:event:allow-listen",
        "core:event:allow-unlisten",
        "dialog:allow-open",
        "dialog:allow-save",
        "opener:allow-reveal-item-in-dir",
      ].sort(),
    );
    const set = read("permissions/sidecar.toml");
    expect(set).toContain('identifier = "allow-sidecar"');
    expect(set).toContain(
      'permissions = ["allow-sidecar-start", "allow-sidecar-send", "allow-sidecar-stop"]',
    );
  });

  test("every process the shell starts is told to open no console window on Windows (#290)", () => {
    const code = read("src/sidecar.rs");
    expect(code.match(/Command::new\(/g)).toHaveLength(1);
    expect(code).toContain("command.creation_flags(CREATE_NO_WINDOW);");
    expect(code).toContain("const CREATE_NO_WINDOW: u32 = 0x0800_0000;");
  });

  test("only bundled assets load: a strict CSP with no remote origin, and no global Tauri object", () => {
    const config = json("tauri.conf.json") as {
      app: { withGlobalTauri: boolean; security: { csp: string; capabilities: string[] } };
      bundle: { active: boolean };
      plugins: Record<string, unknown>;
      build: Record<string, unknown>;
    };
    const { csp } = config.app.security;
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toContain("unsafe-inline");
    // The only non-self source is Tauri's own IPC.
    expect(csp.match(/https?:\/\/[^\s;]+/g)).toEqual(["http://ipc.localhost"]);
    expect(config.app.withGlobalTauri).toBe(false);
    expect(config.app.security.capabilities).toEqual(["main"]);
    expect(config.plugins).toEqual({});
    expect(config.build).not.toHaveProperty("devUrl");
    // The Phase 13 installers ship the app; Tauri's bundler and updater are not used.
    expect(config.bundle.active).toBe(false);
  });

  test("no updater, shell, deep-link or devtools in the crate", () => {
    const cargo = read("Cargo.toml")
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("#"))
      .join("\n");
    for (const banned of [
      "updater",
      "tauri-plugin-shell",
      "deep-link",
      "devtools",
      "tauri-plugin-http",
    ]) {
      expect(cargo).not.toContain(banned);
    }
    // Every dependency is pinned exactly.
    const pins = [...cargo.matchAll(/^(tauri[\w-]*|serde[\w-]*)\s*=\s*(.+)$/gm)].map(
      (m) => m[2] ?? "",
    );
    expect(pins.length).toBeGreaterThan(5);
    for (const pin of pins) expect(pin).toMatch(/"=\d+\.\d+\.\d+"/);
  });

  test("the app's own commands are the three sidecar commands", () => {
    const compact = (path: string) => read(path).replace(/\s+/g, "");
    expect(compact("build.rs")).toContain(
      'commands(&["sidecar_start","sidecar_send","sidecar_stop",])',
    );
    expect(compact("src/lib.rs")).toContain(
      "generate_handler![sidecar_start,sidecar_send,sidecar_stop]",
    );
  });
});
