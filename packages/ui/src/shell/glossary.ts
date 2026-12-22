/**
 * The words the app uses, each said once in plain English (#258). The desktop app's info buttons
 * and its Help open these, and the terminal app's help can show the same list. One copy for every
 * front end: change a meaning here and both say it.
 */

import { AssessmentOutcome } from "@aa/core";

export interface GlossaryEntry {
  /** A stable id, used to open the glossary at this term. */
  readonly id: string;
  readonly term: string;
  readonly means: string;
}

export const GLOSSARY: readonly GlossaryEntry[] = [
  {
    id: "engagement",
    term: "Engagement",
    means:
      "One assessment of one system. Its evidence, answers, decisions and audit log are kept together, encrypted under its passphrase.",
  },
  {
    id: "ism-release",
    term: "ISM release",
    means:
      "A dated edition of the Australian Government's Information Security Manual. An engagement is pinned to one release, so the controls it assesses never change under it.",
  },
  {
    id: "classification",
    term: "Classification",
    means:
      "The highest security classification of the information in the system you assess (NC, OS, P, S or TS). It decides which controls apply and where the AI model may run.",
  },
  {
    id: "control",
    term: "Control",
    means:
      "One requirement in the ISM, such as ISM-1234. Each control applies to some classifications and is assessed against the evidence.",
  },
  {
    id: "evidence",
    term: "Evidence",
    means:
      "The client's documents you add: policies, configurations, screenshots and the like. The app only reads them; the originals are never changed or moved.",
  },
  {
    id: "chunk",
    term: "Chunk",
    means:
      "A short passage of a piece of evidence. Evidence is split into chunks so the app can quote the exact lines that support an answer.",
  },
  {
    id: "embeddings",
    term: "Embeddings",
    means:
      "Numbers that capture what a chunk means, made by the embeddings model on your model server. They let a search find passages by meaning, not just by words.",
  },
  {
    id: "search-index",
    term: "Search index",
    means:
      "The encrypted index of the chunks' words and embeddings that Ask, Map and Gaps search. Rebuild it after a change of embeddings model.",
  },
  {
    id: "map",
    term: "Map",
    means:
      "A first pass that links each control to the evidence that seems to address it. Every link is a proposal for you to review.",
  },
  {
    id: "gaps",
    term: "Gaps",
    means:
      "The controls that the map found little or no evidence for. They are a starting point for requests for information.",
  },
  {
    id: "proposal",
    term: "Proposal",
    means:
      "The model's suggested outcome for a control, with the quotes it rests on. Nothing counts until you accept, edit or reject it.",
  },
  {
    id: "outcome",
    term: "Outcome",
    means: `Your decision on a control, one of: ${AssessmentOutcome.options.join(", ")}. Only an assessor sets it; the model only proposes.`,
  },
  {
    id: "rfi",
    term: "RFI",
    means:
      "A request for information: a question to the client about a control, tracked until it is answered and closed.",
  },
  {
    id: "scope",
    term: "Scope",
    means:
      "Which controls this engagement assesses. Controls out of scope are left out of the map, the gaps and the report.",
  },
  {
    id: "memory",
    term: "Memory",
    means:
      "Notes the app keeps for this engagement, such as facts you confirmed. They help later answers and can be edited or deleted.",
  },
  {
    id: "seal",
    term: "Seal",
    means:
      "A signed record of an export, so anyone can later check that the report has not been changed since it was sealed.",
  },
  {
    id: "audit-log",
    term: "Audit log",
    means:
      "An append-only, tamper-evident record of what was done in the engagement and by whom. Verify it to show that nothing was altered.",
  },
  {
    id: "recovery-key",
    term: "Recovery key",
    means:
      "A one-time code that opens the engagement if the passphrase is lost. It is shown once: write it down and keep it offline.",
  },
  {
    id: "model-server",
    term: "Model server",
    means:
      "The program that runs the AI model, on this computer or your network: llama.cpp's llama-server, Ollama or vLLM. The app sends it what a task needs: your questions, and evidence text for answers and for search by meaning.",
  },
  {
    id: "hosted-provider",
    term: "Hosted provider",
    means:
      "An AI service on the internet, such as OpenAI, Anthropic, Gemini, OpenRouter or the Vercel AI Gateway. Allowed only for NC engagements, after you agree; the agreement is recorded in the audit log.",
  },
];

/** The entry for an id, if there is one. */
export const glossaryEntry = (id: string): GlossaryEntry | undefined =>
  GLOSSARY.find((entry) => entry.id === id);
