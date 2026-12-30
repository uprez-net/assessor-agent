/**
 * @aa/guards: citation verification, quote matching, outcome-vocabulary checks, injection
 * screening (P5-T2). `checkCitations` and `supporting` verify citations alone (an answer of
 * `aa ask`); `runGuards` checks a model's proposal against the evidence without a model
 * and never changes it; `guardFeedback` words the failures for the one retry; `screenText` flags
 * evidence text that reads as instructions to an AI (FR-15), and `screenChunk` a chunk with the
 * one stored before it; `findQuote` locates a quote in a
 * chunk's text after whitespace normalisation.
 */
export { type CitationCheck, checkCitations, supporting } from "#src/citations.ts";
export { type FileKinds, type GuardEvidence, storeEvidence } from "#src/evidence.ts";
export { type GuardReport, guardFeedback, runGuards } from "#src/guards.ts";
export { overlapsFlag, screenChunk, screenText } from "#src/injection.ts";
export { findQuote, findQuotes, normaliseWithOrigin } from "#src/quote.ts";
