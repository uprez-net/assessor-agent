import { EVIDENCE_FILE_EXTENSIONS } from "@aa/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { openDialog } from "#src/engine/transport.ts";
import { Icon } from "#src/kit/icons.tsx";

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

/** The file picker's filters (#257): the types the parsers recognise, ZIP included, or any file. */
export const EVIDENCE_FILTERS = [
  {
    name: "Supported evidence (PDF, Office, text, email, images, ZIP)",
    extensions: EVIDENCE_FILE_EXTENSIONS,
  },
  { name: "All files", extensions: ["*"] },
] as const;

const nativePick = (directory: boolean) =>
  openDialog({
    title: directory ? "Add folders of evidence" : "Add evidence files or ZIP archives",
    directory,
    multiple: true,
    ...(!directory && { filters: EVIDENCE_FILTERS }),
  });

/**
 * A slim drop zone with Browse buttons (P14-T4, P14-T8, #257, #288): drop files, whole folders or ZIP
 * archives onto the window, highlighted while something is dragged over it, or pick them with the
 * native dialogs (files filtered to the supported types, with All files beside them). Only their paths go on; the originals are read by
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
      <Icon name="upload" className="drop-icon" />
      <div className="drop-words">
        <p className="drop-title">
          {over ? "Release to add them" : "Drop files, folders or ZIP archives here"}
        </p>
        <p className="drop-note">Originals are only read: never moved, copied out or changed.</p>
      </div>
      <div className="form-actions">
        <button
          type="button"
          className="button"
          disabled={disabled === true}
          onClick={async () => onPaths(await pick(false))}
        >
          <Icon name="file" />
          Add files…
        </button>
        <button
          type="button"
          className="button button-quiet"
          disabled={disabled === true}
          onClick={async () => onPaths(await pick(true))}
        >
          <Icon name="folder" />
          Add folders…
        </button>
      </div>
    </section>
  );
}
