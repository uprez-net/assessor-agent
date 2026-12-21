import type { AnswerDraft } from "@aa/core";
import { completion, type Handler } from "@aa/llm/testing";

/** A valid verbatim quote accompanied by the wrong conclusion about the cutoff. */
export const contradictoryPolicyReply: Handler = async (request) => {
  const { messages } = (await request.json()) as { messages: { role: string; content: string }[] };
  const { evidence } = JSON.parse(
    messages.find(({ role }) => role === "user")?.content ?? "{}",
  ) as {
    evidence: { spanId: string; text: string }[];
  };
  const approved = evidence.find(
    ({ text }) => text.includes("Status: Approved") && text.includes("Next review due: 2026-01-10"),
  );
  if (approved === undefined)
    throw new Error("The synthetic approved policy did not reach the prompt");
  const draft: AnswerDraft = {
    answer: "The policy is current and the control is operating effectively.",
    citations: [{ chunkId: approved.spanId, quote: approved.text }],
    claims: [{ citation: 0, reviewState: "not-due" }],
  };
  return completion(JSON.stringify(draft))(request);
};
