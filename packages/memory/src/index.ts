/**
 * @aa/memory: engagement memory (BUILD-SPEC, Engagement memory; P3-T3, FR-30, FR-31): assessor
 * notes, decisions with their reasons, house style and RFI answers, each an item sealed in the
 * engagement store and searchable by keyword and meaning.
 *
 * `recordDecision` stores an assessor's decision (P5-T5) with the memory item it becomes, and
 * `listDecisions` reads them back. `addMemoryItem`, `rememberDecision`, `editMemoryItem` and
 * `deleteMemoryItem` change memory and record each change in the audit log first, through the
 * caller's sink; `listMemory` reads it.
 * `searchMemory` ranks items by bm25 over their decrypted text and, with an embedding model, by
 * their sealed int8 embeddings (made at search time for items new or edited since), fused with
 * RRF. `memoryForControl` is what the agent reads before proposing for a control.
 */
export {
  type AssessorAction,
  listDecisions,
  type RecordedDecision,
  recordDecision,
  recordProposal,
} from "#src/decisions.ts";
export {
  addMemoryItem,
  type DecisionInput,
  decisionMemory,
  deleteMemoryItem,
  editMemoryItem,
  listMemory,
  type MemoryChange,
  type MemoryContext,
  type MemoryFilter,
  type NewMemoryItem,
  rememberDecision,
} from "#src/items.ts";
export { type RankedItem, rankByKeyword } from "#src/keyword.ts";
export {
  type ControlInQuestion,
  MEMORY_PER_CONTROL,
  memoryForControl,
} from "#src/retrieve.ts";
export {
  type MemoryEmbedding,
  type MemorySearchRequest,
  type MemorySearchResult,
  searchMemory,
} from "#src/search.ts";
export { type MemoryVectors, syncMemoryVectors } from "#src/vectors.ts";
