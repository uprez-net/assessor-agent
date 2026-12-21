import type { ProposalDraft } from "@aa/core";
import { completion, type Handler } from "./mock-server.ts";

/**
 * A synthetic model for `aa map`, `aa gaps` and `aa ask` behind the mock model server (P5-T4).
 * It reads the evidence spans the request carries (the agent's first user message, JSON data)
 * and cites the first one word for word, or a quote that is in no span when `faithful` is false.
 * With no span it proposes No visibility, citing nothing.
 */

interface Span {
  readonly spanId: string;
  readonly text: string;
}

/** The longest quote the synthetic model takes from a span. */
const QUOTE_CHARS = 40;

export const MADE_UP_QUOTE = "A synthetic sentence that is in no evidence span.";

async function spansOf(request: Request): Promise<{ spans: Span[]; question: boolean }> {
  const body = (await request.json()) as { messages: { role: string; content: string }[] };
  const data = JSON.parse(body.messages.find((m) => m.role === "user")?.content ?? "{}") as {
    evidence?: Span[];
    question?: string;
  };
  return { spans: data.evidence ?? [], question: data.question !== undefined };
}

const citationOf = (span: Span, faithful: boolean) => ({
  chunkId: span.spanId,
  quote: faithful ? span.text.slice(0, QUOTE_CHARS) : MADE_UP_QUOTE,
});

/** One reply: an answer to `aa ask`, else a proposal for the control in the request. */
export const syntheticModel =
  (faithful = true): Handler =>
  async (request) => {
    const { spans, question } = await spansOf(request);
    const first = spans[0];
    const citations = first === undefined ? [] : [citationOf(first, faithful)];
    if (question) {
      const answer = { answer: "The synthetic evidence answers the question.", citations };
      return completion(JSON.stringify(answer))(request);
    }
    const draft: ProposalDraft =
      first === undefined
        ? { outcome: "No visibility", evidenceQuality: "Poor", rationale: "None.", citations }
        : {
            outcome: "Effective",
            evidenceQuality: "Poor",
            rationale: "The synthetic evidence says so.",
            citations,
          };
    return completion(JSON.stringify(draft))(request);
  };
