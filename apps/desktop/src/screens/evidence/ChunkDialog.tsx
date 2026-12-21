import type { GuiEventOf } from "@aa/core";
import { Dialog } from "#src/kit/Dialog.tsx";
import { sizeText } from "#src/kit/format.ts";
import { flaggedPieces } from "#src/screens/evidence/library.ts";

/**
 * One stored file (P14-T8): its facts and its chunks as the engine reads them, each possible
 * prompt injection marked in words (FR-15). The text is evidence: data, never instructions.
 */
export function ChunkDialog({
  detail,
  onClose,
}: {
  detail: GuiEventOf<"evidenceDetail">;
  onClose: () => void;
}) {
  const { file, chunks } = detail;
  return (
    <Dialog title={file.name} onClose={onClose} wide>
      <p className="panel-intro">
        {file.mediaType} · {sizeText(file.sizeBytes)} · <span className="badge">{file.label}</span>
        {file.suppliedBy !== undefined && ` · supplied by ${file.suppliedBy}`} · {chunks.length}{" "}
        chunks
      </p>
      {chunks.length === 0 && <p className="empty">No text was taken from this file.</p>}
      <ol className="chunks">
        {chunks.map((chunk, index) => (
          // Chunks have no id of their own; their order is the file's and never changes here.
          // biome-ignore lint/suspicious/noArrayIndexKey: a chunk's place in the file is its identity
          <li key={index} className="chunk">
            {chunk.entryPath !== undefined && <p className="chunk-entry">{chunk.entryPath}</p>}
            {chunk.flags.length > 0 && (
              <p className="tone-warning">
                <span className="tone-label">Warning: </span>possible prompt injection, kept as data
                and never obeyed
              </p>
            )}
            <p className="chunk-text">
              {flaggedPieces(chunk.text, chunk.flags).map((piece, at) =>
                piece.flag === undefined ? (
                  // biome-ignore lint/suspicious/noArrayIndexKey: pieces are fixed for one chunk
                  <span key={at}>{piece.text}</span>
                ) : (
                  // biome-ignore lint/suspicious/noArrayIndexKey: pieces are fixed for one chunk
                  <mark key={at} className="flagged" title={`Flagged: ${piece.flag}`}>
                    <span className="visually-hidden">[flagged: {piece.flag}] </span>
                    {piece.text}
                  </mark>
                ),
              )}
            </p>
          </li>
        ))}
      </ol>
      <button type="button" className="button" onClick={onClose}>
        Close
      </button>
    </Dialog>
  );
}
