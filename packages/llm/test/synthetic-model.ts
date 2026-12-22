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

async function spansOf(
  request: Request,
): Promise<{ spans: Span[]; question: boolean; inParts: boolean }> {
  const body = (await request.json()) as { messages: { role: string; content: string }[] };
  const data = JSON.parse(body.messages.find((m) => m.role === "user")?.content ?? "{}") as {
    evidence?: Span[];
    question?: string;
  };
  const system = body.messages.find((m) => m.role === "system")?.content ?? "";
  return {
    spans: data.evidence ?? [],
    question: data.question !== undefined,
    inParts: system.includes("Answer in parts"),
  };
}

/**
 * An answer as the request's prompt asks for it: in parts for ask@4 on (#273), else as one
 * answer (ask@1, ask@3).
 */
export const answerReply = (
  inParts: boolean,
  text: string,
  citations: readonly { chunkId: string; quote: string }[],
  extra: { insufficient?: true; claims?: readonly unknown[] } = {},
) => {
  const { insufficient, claims } = extra;
  const flag = insufficient === undefined ? {} : { insufficient };
  if (!inParts) return { answer: text, citations, ...flag, ...(claims && { claims }) };
  return { parts: [{ text, citations, ...(claims && { claims }) }], ...flag };
};

const citationOf = (span: Span, faithful: boolean) => ({
  chunkId: span.spanId,
  quote: faithful ? span.text.slice(0, QUOTE_CHARS) : MADE_UP_QUOTE,
});

/** One reply: an answer to `aa ask`, else a proposal for the control in the request. */
export const syntheticModel =
  (faithful = true): Handler =>
  async (request) => {
    const { spans, question, inParts } = await spansOf(request);
    const first = spans[0];
    const citations = first === undefined ? [] : [citationOf(first, faithful)];
    if (question) {
      const answer = answerReply(
        inParts,
        "The synthetic evidence answers the question.",
        citations,
      );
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
