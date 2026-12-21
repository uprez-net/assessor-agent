import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { openDialog } from "#src/engine/transport.ts";

/** Tauri's own drag-and-drop event: the dropped files' and folders' paths (no file is read here). */
interface DropPayload {
  readonly paths: readonly string[];
}

export interface DropZoneProps {
  readonly label: string;
  /** Called with every path dropped or picked; the app never copies or reads the files itself. */
  readonly onPaths: (paths: readonly string[]) => void;
  readonly disabled?: boolean | undefined;
  /** Tests and the gallery pass their own pickers. */
  readonly pick?: (directory: boolean) => Promise<string[]>;
}

const nativePick = (directory: boolean) =>
  openDialog({
    title: directory ? "Add folders of evidence" : "Add evidence files",
    directory,
    multiple: true,
  });

/**
 * A large drop zone with Browse buttons (P14-T4, P14-T8): drop files or whole folders onto the
 * window, or pick them with the native dialogs. Only their paths go on; the originals are read by
 * the engine, never moved or changed.
 */
export function DropZone({ label, onPaths, disabled, pick = nativePick }: DropZoneProps) {
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (disabled === true) return;
    const offs: Promise<() => void>[] = [
      listen<DropPayload>("tauri://drag-drop", (event) => {
        setOver(false);
        if (event.payload.paths.length > 0) onPaths(event.payload.paths);
      }),
      listen("tauri://drag-enter", () => setOver(true)),
      listen("tauri://drag-leave", () => setOver(false)),
    ];
    return () => {
      for (const off of offs) void off.then((unlisten) => unlisten()).catch(() => undefined);
    };
  }, [disabled, onPaths]);
  return (
    <section className={`drop-zone${over ? " is-over" : ""}`} aria-label={label}>
      <p className="drop-title">
        {over ? "Release to add" : "Drop files or folders anywhere in this window"}
      </p>
      <p className="drop-note">Originals are only read: never moved, copied out or changed.</p>
      <div className="form-actions">
        <button
          type="button"
          className="button"
          disabled={disabled === true}
          onClick={async () => onPaths(await pick(false))}
        >
          Add files…
        </button>
        <button
          type="button"
          className="button button-quiet"
          disabled={disabled === true}
          onClick={async () => onPaths(await pick(true))}
        >
          Add folders…
        </button>
      </div>
    </section>
  );
}
