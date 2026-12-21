import { evidenceLocationText, type SearchHit, SearchReport } from "@aa/core";
import { useState } from "react";
import { DataTable } from "#src/kit/DataTable.tsx";
import { Dialog } from "#src/kit/Dialog.tsx";
import { EmptyState } from "#src/kit/Feedback.tsx";
import { ResultView } from "#src/screens/ResultView.tsx";

interface Ranked extends SearchHit {
  readonly rank: number;
}

/** Why the search ran on keywords alone, in words. */
const keywordWords = (report: SearchReport): string | null =>
  report.mode === "keyword"
    ? `Keyword search only (${report.keywordOnly ?? "no embeddings model"}): hits match the words, not their meaning.`
    : null;

/**
 * `aa search --json`'s hits as a table (P14-T9): rank, where (file, inner file, page, lines or
 * cells), the excerpt and the score; opening a hit shows its excerpts, and Copy gives its
 * citation. A report the screen cannot read is drawn as plain facts instead.
 */
export function SearchHits({ data }: { data: unknown }) {
  const [open, setOpen] = useState<Ranked | null>(null);
  const parsed = SearchReport.safeParse(data);
  if (!parsed.success) return <ResultView data={data} label="Search" />;
  const report = parsed.data;
  const hits: Ranked[] = report.hits.map((hit, index) => ({ ...hit, rank: index + 1 }));
  const note = keywordWords(report);
  return (
    <>
      {note !== null && <p className="panel-intro">{note}</p>}
      {hits.length === 0 ? (
        <EmptyState title="No hits" icon="search">
          Try other words, "any of the words", or a shorter phrase.
        </EmptyState>
      ) : (
        <DataTable<Ranked>
          label="Search hits"
          rows={hits}
          rowKey={(hit) => hit.chunkId}
          onOpen={setOpen}
          columns={[
            { key: "rank", label: "Rank", value: (hit) => hit.rank },
            { key: "where", label: "Where", value: (hit) => evidenceLocationText(hit) },
            { key: "excerpt", label: "Excerpt", value: (hit) => hit.excerpt },
            { key: "score", label: "Score", value: (hit) => Number(hit.score.toFixed(3)) },
          ]}
        />
      )}
      {open !== null && (
        <Dialog title={`Hit ${open.rank}`} onClose={() => setOpen(null)} wide>
          <p className="panel-intro">{evidenceLocationText(open)}</p>
          {[open.excerpt, ...(open.moreExcerpts ?? [])].map((excerpt) => (
            <blockquote key={excerpt} className="citation-passage">
              {excerpt}
            </blockquote>
          ))}
          <div className="form-actions">
            <button
              type="button"
              className="button button-quiet"
              onClick={() => void navigator.clipboard?.writeText(evidenceLocationText(open))}
            >
              Copy the citation
            </button>
            <button type="button" className="button" onClick={() => setOpen(null)}>
              Close
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
