import type { ReviewItem } from "@aa/ui/pure";
import { highlightedLines, statusLabel } from "@aa/ui/pure";
import { OutcomeBadge, StatusText } from "#src/screens/review/ControlList.tsx";

/**
 * The selected control (P14-T11): its statement, the proposal (outcome, evidence quality,
 * justification, the model that proposed it), the current decision beside a newer proposal (FR-31), and the cited evidence
 * with every quoted range marked (FR-21).
 */
export function ControlPane({ item }: { item: ReviewItem }) {
  const { proposal, decision } = item;
  return (
    <div className="review-pane">
      <div className="review-heading">
        <h2 className="panel-title">{item.control.ismId}</h2>
        <StatusText status={statusLabel(item)} />
      </div>
      <p>{item.control.statement}</p>
      {proposal === undefined ? (
        <p className="empty">No proposal: set an outcome with Edit.</p>
      ) : (
        <dl className="facts">
          <div className="fact">
            <dt>Proposed outcome</dt>
            <dd>
              {proposal.outcome === undefined ? (
                "none (needs the assessor)"
              ) : (
                <OutcomeBadge outcome={proposal.outcome} />
              )}
            </dd>
          </div>
          {proposal.evidenceQuality !== undefined && (
            <div className="fact">
              <dt>Evidence quality</dt>
              <dd>{proposal.evidenceQuality}</dd>
            </div>
          )}
          {proposal.rationale !== undefined && (
            <div className="fact">
              <dt>Justification</dt>
              <dd>{proposal.rationale}</dd>
            </div>
          )}
          <div className="fact">
            <dt>Proposed by</dt>
            <dd>
              {proposal.model}, {proposal.citations.length} verified quotes
            </dd>
          </div>
        </dl>
      )}
      {decision !== undefined && (
        <p className="review-decision">
          <span className="tone-label">Your decision: </span>
          {decision.action} · {decision.outcome}
          {decision.rationale !== undefined && ` · ${decision.rationale}`}
        </p>
      )}
      <h3 className="panel-title">Evidence</h3>
      {item.evidence.length === 0 && <p className="empty">No evidence cited.</p>}
      <section aria-label="Evidence cited">
        {item.evidence.map((chunk) => (
          <section
            key={`${chunk.file}:${chunk.text.length}:${chunk.spans[0]?.start ?? 0}`}
            className="review-chunk"
            aria-label={chunk.file}
          >
            <p className="chunk-entry">{chunk.file}</p>
            <p className="chunk-text">
              {highlightedLines(chunk.text, chunk.spans).map((line, at) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: lines are fixed for one chunk
                <span key={at} className="evidence-line">
                  {line.map((segment, i) =>
                    segment.cited ? (
                      // biome-ignore lint/suspicious/noArrayIndexKey: segments are fixed for one line
                      <mark key={i}>
                        <span className="visually-hidden">[quoted] </span>
                        {segment.text}
                      </mark>
                    ) : (
                      // biome-ignore lint/suspicious/noArrayIndexKey: segments are fixed for one line
                      <span key={i}>{segment.text}</span>
                    ),
                  )}
                  {"\n"}
                </span>
              ))}
            </p>
          </section>
        ))}
      </section>
    </div>
  );
}
