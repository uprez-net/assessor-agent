import { useState } from "react";

export interface CitationChipProps {
  /** The verified quote (FR-21). */
  readonly quote: string;
  readonly file: string;
  /** Where in the file: a page, lines or cells. */
  readonly location?: string | undefined;
  /** The passage around the quote, when the screen has it; the quote is highlighted in it. */
  readonly passage?:
    | { readonly text: string; readonly start: number; readonly end: number }
    | undefined;
}

/** A verified quote with its source and location, that opens the passage (P14-T4, FR-21). */
export function CitationChip({ quote, file, location, passage }: CitationChipProps) {
  const [open, setOpen] = useState(false);
  return (
    <span className="citation">
      <button
        type="button"
        className="citation-chip"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className="citation-file">{file}</span>
        {location !== undefined && <span className="citation-where"> · {location}</span>}
      </button>
      {open && (
        <blockquote className="citation-passage">
          {passage === undefined ? (
            <mark>{quote}</mark>
          ) : (
            <>
              {passage.text.slice(0, passage.start)}
              <mark>{passage.text.slice(passage.start, passage.end)}</mark>
              {passage.text.slice(passage.end)}
            </>
          )}
        </blockquote>
      )}
    </span>
  );
}
