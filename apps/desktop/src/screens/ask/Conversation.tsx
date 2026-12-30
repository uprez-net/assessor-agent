import {
  type AnswerPart as AnswerPartReport,
  askAnswerNotice,
  askCitationLocationText,
  askCutoffText,
  CORRECTION_LABEL,
  KEYWORD_ONLY,
  type KeywordOnlyReason,
} from "@aa/core";
import { useEffect, useId, useRef, useState } from "react";
import { BlockedNote } from "#src/kit/BlockedNote.tsx";
import { CitationChip } from "#src/kit/Citation.tsx";
import { ErrorBanner } from "#src/kit/Feedback.tsx";
import { recall, reportOf } from "#src/screens/ask/ask.ts";
import { useApp, useAppState, useBlocked } from "#src/shell/context.ts";
import type { Turn } from "#src/state/app-state.ts";
import { Button } from "#src/ui/button.tsx";
import { Input, Textarea } from "#src/ui/input.tsx";

/** The one line saying the evidence search ran by keyword alone, and why (#269). */
function SearchNote({ reason }: { reason: KeywordOnlyReason | undefined }) {
  if (reason === undefined) return null;
  return (
    <p className="turn-meta">
      <span className="tone-label">Note: </span>
      {KEYWORD_ONLY[reason]}.
    </p>
  );
}

function Answer({ turn }: { turn: Turn }) {
  if (turn.pending) return <p className="turn-pending">Checking every quote against its source…</p>;
  const report = reportOf(turn.report);
  if (report === null)
    return (
      <>
        {turn.errors.map((error) => (
          <ErrorBanner key={`${error.code}:${error.message}`} error={error} />
        ))}
      </>
    );
  if (report.parts === undefined || report.parts.length === 0)
    return (
      <>
        <p className="turn-refused">
          <span className="tone-label">Note: </span>
          {askAnswerNotice(report)}
          {report.error !== undefined && ` ${report.error.message}`}
        </p>
        <SearchNote reason={report.keywordOnly} />
      </>
    );
  return (
    <>
      {report.parts.map((part) => (
        <AnswerPart key={`${part.text}:${part.citations[0]?.span.chunkId}`} part={part} />
      ))}
      {report.notShown !== undefined && (
        <p className="turn-meta">
          <span className="tone-label">Not shown in the evidence: </span>
          {report.notShown.join("; ")}
        </p>
      )}
      {report.status === "partial" && (
        <p className="turn-refused">
          <span className="tone-label">Note: </span>
          {askAnswerNotice(report)}
        </p>
      )}
      <p className="turn-meta">
        {report.citations.length} verified {report.citations.length === 1 ? "quote" : "quotes"} ·{" "}
        {report.model}
        {report.asOf !== undefined && ` · ${askCutoffText(report.asOf)}`}
      </p>
      <SearchNote reason={report.keywordOnly} />
    </>
  );
}

/** One part of an answer (#273): its words, a chip per verified quote, and the code's correction. */
function AnswerPart({ part }: { part: AnswerPartReport }) {
  return (
    <div className="answer-part">
      <p className="turn-answer">{part.text}</p>
      <p className="turn-sources">
        {part.citations.map((citation) => (
          <CitationChip
            key={`${citation.span.chunkId}:${citation.span.start}`}
            quote={citation.span.quote}
            file={askCitationLocationText(citation)}
          />
        ))}
      </p>
      {part.correction !== undefined && (
        <p className="turn-refused">
          <span className="tone-label">{CORRECTION_LABEL}: </span>
          {part.correction}
        </p>
      )}
    </div>
  );
}

/**
 * Ask (P14-T9): the questions and the answers as a conversation. An answer appears only once every
 * quote is checked (FR-21), with each quote as a chip that opens it; an answer the guards refused
 * says why and shows none of its words. Up and Down recall earlier questions. Nothing is kept:
 * the conversation lives in memory and goes on lock or Clear.
 */
export function Conversation() {
  const app = useApp();
  const turns = useAppState((state) => state.conversation);
  const blocked = useBlocked({ request: "ask" });
  const [question, setQuestion] = useState("");
  const [asOf, setAsOf] = useState("");
  const [at, setAt] = useState(turns.length);
  const inputId = useId();
  const end = useRef<HTMLDivElement>(null);
  const asked = turns.map((turn) => turn.question);
  useEffect(() => {
    // Only a new or changed turn moves the page: typing and notices keep the reader's place.
    if (turns.length > 0) end.current?.scrollIntoView?.({ block: "end" });
  }, [turns]);
  const send = () => {
    const text = question.trim();
    if (text === "" || blocked !== null) return;
    setQuestion("");
    setAt(asked.length + 1);
    void app.ask(text, asOf || undefined);
  };
  return (
    <div className="conversation">
      <section
        className="fill-scroll"
        aria-label="Questions and answers"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take keyboard focus (WCAG 2.1.1)
        tabIndex={0}
      >
        <ol className="turns fill-column" aria-label="Conversation" aria-live="polite">
          {turns.map((turn) => (
            <li key={turn.id} className="turn">
              <p className="turn-question">
                <span className="visually-hidden">You asked: </span>
                {turn.question}
              </p>
              <div className="turn-reply">
                <span className="visually-hidden">Answer: </span>
                <Answer turn={turn} />
              </div>
            </li>
          ))}
        </ol>
        {turns.length === 0 && (
          <p className="empty fill-column">
            Ask about the evidence. Every answer quotes it, and every quote is checked against its
            source.
          </p>
        )}
        <div ref={end} />
      </section>
      <form
        className="composer fill-column"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <label htmlFor={inputId} className="visually-hidden">
          Question
        </label>
        <Textarea
          id={inputId}
          rows={2}
          className="min-h-0 resize-none border-0 bg-transparent px-2 focus-visible:outline-none"
          value={question}
          placeholder="Ask a question about the evidence"
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              send();
            } else if (
              (event.key === "ArrowUp" || event.key === "ArrowDown") &&
              !question.includes("\n")
            ) {
              event.preventDefault();
              const moved = recall(
                asked,
                Math.min(at, asked.length),
                event.key === "ArrowUp" ? -1 : 1,
              );
              setAt(moved.at);
              setQuestion(moved.text);
            }
          }}
        />
        <div className="composer-actions">
          <label className="composer-cutoff">
            Assessment cutoff (optional)
            <Input
              type="date"
              className="w-auto"
              value={asOf}
              onChange={(event) => setAsOf(event.target.value)}
            />
          </label>
          <Button
            variant="secondary"
            disabled={turns.length === 0}
            onClick={() => app.clearConversation()}
          >
            Clear conversation
          </Button>
          <Button type="submit" disabled={blocked !== null || question.trim() === ""}>
            Ask
          </Button>
        </div>
        <BlockedNote blocked={blocked} />
      </form>
    </div>
  );
}
