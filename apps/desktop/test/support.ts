import type { EngineStatus, MenuId, Started, Transport } from "#src/engine/transport.ts";
import type { SettingsStorage } from "#src/state/settings.ts";

/** A transport the test plays the shell and the engine through: it records lines sent. */
export interface FakeTransport extends Transport {
  readonly sent: Record<string, unknown>[];
  /** Delivers one event line, as the engine would. */
  line(event: Record<string, unknown>): void;
  status(status: EngineStatus): void;
  menu(id: MenuId): void;
  close(): void;
  stops: boolean[];
  /** Answers each request with `done` (and what `reply` returns first) as soon as it is sent. */
  reply?: (request: Record<string, unknown>) => Record<string, unknown>[];
}

export function fakeTransport(
  started: Partial<Started> = {},
  startError?: EngineStatus,
): FakeTransport {
  const lines = new Set<(line: string) => void>();
  const statuses = new Set<(status: EngineStatus) => void>();
  const menus = new Set<(id: MenuId) => void>();
  const closes = new Set<() => void>();
  const fake: FakeTransport = {
    sent: [],
    stops: [],
    async start() {
      if (startError !== undefined) throw startError;
      return { appVersion: "9.9.9", sidecarVersion: "9.9.9", launch: {}, ...started };
    },
    async send(text) {
      const request = JSON.parse(text) as Record<string, unknown>;
      fake.sent.push(request);
      const reply = fake.reply;
      if (reply !== undefined) {
        queueMicrotask(() => {
          for (const event of reply(request)) fake.line({ requestId: request.id, ...event });
          fake.line({ event: "done", requestId: request.id });
        });
      }
    },
    async stop(quit) {
      fake.stops.push(quit);
    },
    onLine: (listener) => void lines.add(listener),
    onStatus: (listener) => void statuses.add(listener),
    onMenu: (listener) => void menus.add(listener),
    onCloseRequested: (listener) => void closes.add(listener),
    line: (event) => {
      for (const listener of lines) listener(JSON.stringify(event));
    },
    status: (status) => {
      for (const listener of statuses) listener(status);
    },
    menu: (id) => {
      for (const listener of menus) listener(id);
    },
    close: () => {
      for (const listener of closes) listener();
    },
  };
  return fake;
}

/** Local storage in memory. */
export function memoryStorage(
  initial: Record<string, string> = {},
): SettingsStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

/** Lets queued microtasks and promise chains run. */
export const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};
