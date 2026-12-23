import { type Chunk, type CitationClaim, ok, type Result } from "@aa/core";
import { type CitationCheck, checkCitations, type GuardEvidence } from "@aa/guards";

/** The spans a question is answered from, at most (#273, A7). */
export const ASK_SPANS = 8;
/** The search hits read to fill `ASK_SPANS` once neighbours are merged. */
export const ASK_CANDIDATES = 2 * ASK_SPANS;
/** The shortest shared text that makes two neighbouring chunks one passage. */
const MIN_OVERLAP_CHARS = 20;

/** A hit as search gives it: the chunk and its context header. */
interface Hit {
  readonly chunk: Chunk;
  readonly context?: string | undefined;
}

/**
 * One span shown to the model: a run of neighbouring chunks of one file, read as one passage
 * (`chunk`, with the first chunk's id and the joined text), and the chunks it is made of, which
 * are what its citations are checked against and recorded in.
 */
export interface AskSpan {
  readonly chunk: Chunk;
  readonly context?: string | undefined;
  readonly members: readonly Chunk[];
}

/** The length of the longest end of `a` that starts `b`, when it is long enough to be overlap. */
function overlapOf(a: string, b: string): number {
  for (let length = Math.min(a.length, b.length); length >= MIN_OVERLAP_CHARS; length -= 1) {
    if (a.endsWith(b.slice(0, length))) return length;
  }
  return 0;
}

/** True when a chunk stops inside a sentence: no closing mark and not a table row. */
const endsMidSentence = (text: string): boolean => !/[.!?:;)\]"'”’|]$/.test(text.trimEnd());

/** The run of chunks as one passage: each overlap given once, other joins as a new paragraph. */
function passage(members: readonly Chunk[], context: string | undefined): AskSpan {
  const [first, ...rest] = members as [Chunk, ...Chunk[]];
  let text = first.text;
  let previous = first.text;
  for (const member of rest) {
    const shared = overlapOf(previous, member.text);
    text += shared > 0 ? member.text.slice(shared) : `\n\n${member.text}`;
    previous = member.text;
  }
  const last = members.at(-1) as Chunk;
  const lineEnd = last.lineEnd === undefined ? {} : { lineEnd: last.lineEnd };
  const { cellRange: _cells, ...located } = first;
  const chunk = members.length === 1 ? first : { ...located, text, ...lineEnd };
  return { chunk, members, ...(context === undefined ? {} : { context }) };
}

/**
 * The spans for a question from search hits in rank order (#273, A7): a hit that overlaps a
 * neighbour already chosen from the same file joins it as one passage instead of taking a slot
 * (one that bridges two passages joins them, freeing a slot), a passage that stops mid-sentence gets the chunk after it, and new passages are taken until
 * `budget`. Each passage keeps the context header of its best-ranked hit.
 */
export async function askSpans(
  hits: readonly Hit[],
  evidence: GuardEvidence,
  budget = ASK_SPANS,
): Promise<Result<AskSpan[]>> {
  const runs: { members: Chunk[]; context: string | undefined }[] = [];
  const taken = new Set<string>();
  for (const { chunk, context } of hits) {
    if (taken.has(chunk.id)) continue;
    const before = await evidence.before(chunk);
    if (!before.ok) return before;
    const after = await evidence.after(chunk);
    if (!after.ok) return after;
    const joinsEnd = runs.find(
      ({ members }) =>
        members.at(-1)?.id === before.value?.id &&
        overlapOf(before.value?.text ?? "", chunk.text) > 0,
    );
    const joinsStart = runs.find(
      ({ members }) =>
        members[0]?.id === after.value?.id && overlapOf(chunk.text, after.value?.text ?? "") > 0,
    );
    if (joinsEnd !== undefined && joinsStart !== undefined && joinsEnd !== joinsStart) {
      // The hit bridges two passages: they become one, kept in the better-ranked one's slot.
      const [kept, merged] =
        runs.indexOf(joinsEnd) < runs.indexOf(joinsStart)
          ? [joinsEnd, joinsStart]
          : [joinsStart, joinsEnd];
      kept.members = [...joinsEnd.members, chunk, ...joinsStart.members];
      runs.splice(runs.indexOf(merged), 1);
    } else if (joinsEnd !== undefined) joinsEnd.members.push(chunk);
    else if (joinsStart !== undefined) joinsStart.members.unshift(chunk);
    else if (runs.length < budget) runs.push({ members: [chunk], context });
    else continue;
    taken.add(chunk.id);
  }
  for (const run of runs) {
    const last = run.members.at(-1) as Chunk;
    if (!endsMidSentence(last.text)) continue;
    const next = await evidence.after(last);
    if (!next.ok) return next;
    if (next.value !== null && !taken.has(next.value.id)) {
      run.members.push(next.value);
      taken.add(next.value.id);
    }
  }
  return ok(runs.map(({ members, context }) => passage(members, context)));
}

/**
 * Checks citations of spans: a citation of a passage is checked against each chunk it is made of
 * in turn, and verified in the first that holds its quote outside flagged text (else the first
 * that holds it at all), so a verified span always names one stored chunk and its offsets. A
 * quote that runs across the join of two chunks is in neither, and is refused.
 */
export async function checkSpanCitations(
  claims: readonly CitationClaim[],
  spans: ReadonlyMap<string, AskSpan>,
  evidence: GuardEvidence,
): Promise<Result<CitationCheck[]>> {
  const tries = claims.map((claim) =>
    (spans.get(claim.chunkId)?.members ?? [{ id: claim.chunkId }]).map(({ id }) => ({
      chunkId: id,
      quote: claim.quote,
    })),
  );
  const checks = await checkCitations(tries.flat(), evidence);
  if (!checks.ok) return checks;
  let at = 0;
  return ok(
    tries.map((attempts) => {
      const mine = checks.value.slice(at, at + attempts.length);
      at += attempts.length;
      const verified = mine.filter((check) => check.status === "verified");
      return verified.find((check) => !check.flagged) ?? verified[0] ?? (mine[0] as CitationCheck);
    }),
  );
}
