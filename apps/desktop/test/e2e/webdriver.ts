/**
 * A small WebDriver client for the desktop app's end-to-end tests (#246): it talks to
 * tauri-driver on this machine only (127.0.0.1; the repo's network check holds it to that,
 * decision 0010). It is test code: nothing in the app uses it.
 */

const DRIVER = "http://127.0.0.1:4444";

type Json = Record<string, unknown>;

async function call(method: string, path: string, body?: Json): Promise<unknown> {
  const response = await fetch(`${DRIVER}${path}`, {
    method,
    headers: { "content-type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const reply = (await response.json()) as { value: unknown };
  if (!response.ok) throw new Error(`WebDriver ${method} ${path}: ${JSON.stringify(reply.value)}`);
  return reply.value;
}

export interface Session {
  /** Runs a script in the page and returns its value. */
  run<T>(script: string, ...args: unknown[]): Promise<T>;
  /** Waits until `script` returns a truthy value, or fails after `ms`. */
  until<T>(script: string, ms?: number, ...args: unknown[]): Promise<T>;
  /** Waits for the `nth` field `css` finds (the first by default), then fills it as typing does. */
  type(css: string, text: string, nth?: number): Promise<void>;
  close(): Promise<void>;
}

/** Starts the app under tauri-driver with `args`, and drives it. */
export async function startApp(application: string, args: readonly string[]): Promise<Session> {
  const created = (await call("POST", "/session", {
    capabilities: { alwaysMatch: { "tauri:options": { application, args } } },
  })) as { sessionId: string };
  const base = `/session/${created.sessionId}`;
  const run = async <T>(script: string, ...args: unknown[]): Promise<T> =>
    (await call("POST", `${base}/execute/sync`, { script, args })) as T;
  const until = async <T>(script: string, ms = 20_000, ...args: unknown[]): Promise<T> => {
    const end = Date.now() + ms;
    for (;;) {
      const value = await run<T>(script, ...args);
      if (value) return value;
      if (Date.now() > end) {
        const screen = await run<string>("return document.body.innerText").catch(() => "");
        throw new Error(`timed out waiting for: ${script}\nthe window shows:\n${screen}`);
      }
      await Bun.sleep(200);
    }
  };
  return {
    run,
    until,
    async type(css, text, nth = 0) {
      await until(
        "const i = document.querySelectorAll(arguments[0])[arguments[2]]; if (!i) return false; const proto = i instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(i, arguments[1]); i.dispatchEvent(new Event('input', { bubbles: true })); return true;",
        20_000,
        css,
        text,
        nth,
      );
    },
    async close() {
      await call("DELETE", base);
    },
  };
}
