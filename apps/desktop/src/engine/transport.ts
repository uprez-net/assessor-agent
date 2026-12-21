import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/**
 * How the webview reaches the shell (decision 0010): three commands for the sidecar, and the
 * events the shell sends. Nothing else is asked of Rust, and Rust passes the sidecar's lines on
 * as they are. Tests use a fake transport.
 */

/** What the shell says about the engine besides its lines. */
export type EngineStatus =
  | { readonly state: "running"; readonly restarted: boolean }
  | { readonly state: "stopped" }
  | { readonly state: "missing" }
  | { readonly state: "mismatch"; readonly app: string; readonly sidecar: string };

/** What starting the engine tells the webview. */
export interface Started {
  readonly appVersion: string;
  readonly sidecarVersion: string;
  /** The launch arguments: a data folder, and an engagement to open first. */
  readonly launch: { readonly dataDir?: string | null; readonly engagement?: string | null };
}

/** A native menu item the assessor chose. */
export type MenuId = "about" | "help" | "lock" | "switch" | "quit";

export interface Transport {
  /** Starts the engine, or restarts it; refused with the status that stopped it. */
  start(dataDir: string | undefined): Promise<Started>;
  send(line: string): Promise<void>;
  /** Stops the engine (it locks the engagement first); with `quit`, then closes the app. */
  stop(quit: boolean): Promise<void>;
  onLine(listener: (line: string) => void): void;
  onStatus(listener: (status: EngineStatus) => void): void;
  onMenu(listener: (id: MenuId) => void): void;
  /** The window's close button: the app decides whether to quit. */
  onCloseRequested(listener: () => void): void;
}

/** The transport over Tauri's IPC. */
export const tauriTransport: Transport = {
  start: (dataDir) => invoke<Started>("sidecar_start", { dataDir: dataDir ?? null }),
  send: (line) => invoke<void>("sidecar_send", { line }),
  stop: (quit) => invoke<void>("sidecar_stop", { quit }),
  onLine: (listener) => void listen<string>("sidecar://line", (event) => listener(event.payload)),
  onStatus: (listener) =>
    void listen<EngineStatus>("sidecar://status", (event) => listener(event.payload)),
  onMenu: (listener) => void listen<MenuId>("app://menu", (event) => listener(event.payload)),
  onCloseRequested: (listener) => void listen("app://close-requested", () => listener()),
};

/** A native file or folder dialog (the dialog plugin's own commands; no other plugin API). */
export interface DialogOptions {
  readonly title: string;
  readonly directory?: boolean;
  readonly multiple?: boolean;
  readonly filters?: readonly { readonly name: string; readonly extensions: readonly string[] }[];
  readonly defaultPath?: string;
}

/** Paths the assessor picked, or none when they cancelled. */
export async function openDialog(options: DialogOptions): Promise<string[]> {
  const picked = await invoke<string | string[] | null>("plugin:dialog|open", { options });
  if (picked === null) return [];
  return Array.isArray(picked) ? picked : [picked];
}

/** A new file's path the assessor chose, or null when they cancelled. */
export const saveDialog = (options: DialogOptions): Promise<string | null> =>
  invoke<string | null>("plugin:dialog|save", { options });

/** Shows a file or folder in the system's file manager. */
export const revealInFolder = (path: string): Promise<void> =>
  invoke<void>("plugin:opener|reveal_item_in_dir", { paths: [path] });
