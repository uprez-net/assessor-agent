import { PromptVersion } from "@aa/core";
import askFile from "../prompts/ask.md" with { type: "text" };
import askV1File from "../prompts/ask-v1.md" with { type: "text" };
import askV3File from "../prompts/ask-v3.md" with { type: "text" };
import proposeFile from "../prompts/propose.md" with { type: "text" };
import proposeV1File from "../prompts/propose-v1.md" with { type: "text" };

/**
 * The agent's prompts (BUILD-SPEC, Agent loop, Prompts): Markdown files in `prompts/`, each with
 * a header that gives its version and a changelog, embedded in the binary. The version goes into
 * every model call's audit entry and every `Proposal`, so a prompt's text never changes without
 * its version (and an evaluation run attached to the pull request).
 */

/** A prompt's version and its text, the header taken off. */
export interface VersionedPrompt {
  readonly version: PromptVersion;
  readonly text: string;
}

const HEADER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/;
const VERSION_LINE = /^version:\s*(\S+)\s*$/m;

/**
 * The prompt in `file`: a `---` fenced header with a `version:` line and a changelog that names
 * that version, then the text. Throws on a malformed file: the files are ours, so it is a
 * programmer error, and the prompt tests catch it.
 */
export function parsePrompt(file: string): VersionedPrompt {
  const [, header = "", body = ""] = HEADER.exec(file) ?? [];
  const version = PromptVersion.parse(VERSION_LINE.exec(header)?.[1]);
  const text = body.trim();
  if (text === "" || !header.includes(`- ${version} (`)) {
    throw new Error(`The prompt file of ${version} has no text or no changelog entry for it`);
  }
  return { version, text };
}

/** The proposal prompt: one control, its evidence, memory and rule findings, the tools. */
export const PROPOSE_PROMPT = parsePrompt(proposeFile);

/** The question prompt of `aa ask`: a question and the evidence spans found for it. */
export const ASK_PROMPT = parsePrompt(askFile);
export const ASK_PROMPTS: readonly VersionedPrompt[] = [
  parsePrompt(askV1File),
  parsePrompt(askV3File),
  ASK_PROMPT,
];

/**
 * Whether a question prompt answers in parts (ask@4 on, #273): a `PartsDraft`, with span
 * metadata and the conversation's earlier turns; ask@1 and ask@3 answer as one `AnswerDraft`.
 */
export const answersInParts = (prompt: VersionedPrompt): boolean =>
  Number(prompt.version.split("@")[1]) >= 4;

/**
 * Whether a proposal prompt reads each span's page and context header (`placedSpanData`, #272):
 * propose@2 on. propose@1 is sent the chunk's text alone, as it was written for.
 */
export const proposeReadsPlacedSpans = (prompt: VersionedPrompt): boolean =>
  Number(prompt.version.split("@")[1]) >= 2;

/**
 * Every proposal prompt version the tuning loop compares (P5-T6), newest last. A changed prompt
 * is a new version file added here, so the evaluation runs it beside the one in use.
 */
export const PROPOSE_PROMPTS: readonly VersionedPrompt[] = [
  parsePrompt(proposeV1File),
  PROPOSE_PROMPT,
];
