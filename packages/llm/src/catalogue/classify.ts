import type { ModelKind } from "@aa/core";

/**
 * What a model is for, from its id alone (#264): the fallback for a provider that lists names
 * only (OpenAI, local servers), marked `inferred`. The tests pin each rule with real ids.
 */

/** Embedding families by name: `embed` anywhere, or a known family as a whole word. */
const EMBEDDING =
  /embed|(?:^|[-_/:.])(?:bge|e5|gte|minilm|nomic|mxbai|arctic-embed|jina-clip|voyage(?!-?rerank))(?:[-_.:]|$)/;
const RERANK = /rerank/;
const MODERATION = /moderation|llama-?guard|shieldgemma|(?:^|[-_/])guard(?:[-_.:]|$)/;
const AUDIO =
  /whisper|(?:^|[-_/.])tts(?:[-_.:]|$)|transcri|audio|speech|lyria|realtime|(?:^|[-_/.])live(?:[-_.:]|$)/;
const IMAGE =
  /dall-e|gpt-image|imagen|image|nano-banana|flux|stable-diffusion|sdxl|(?:^|[-_/])veo(?:[-_.:]|$)|sora|video/;
const OTHER = /computer-use|robotics|(?:^|[-_/])aqa(?:[-_.:]|$)|deep-research|codex-mini/;
const REASONING =
  /(?:^|[-_/])o\d(?:[-_.:]|$)|reason|thinking|(?:^|[-_/])r1(?:[-_.:]|$)|qwq|magistral|deepseek-r/;

/**
 * Ids carry a creator (`openai/...`) or a server prefix (`models/...`) the rules ignore: they
 * see the last segment only. The full id is still the one requests are sent with.
 */
const bare = (id: string) => id.toLowerCase().split("/").pop() ?? "";

export function kindFromId(id: string): ModelKind {
  const name = bare(id);
  if (RERANK.test(name)) return "rerank";
  if (EMBEDDING.test(name)) return "embedding";
  if (MODERATION.test(name)) return "moderation";
  if (AUDIO.test(name)) return "audio";
  if (IMAGE.test(name)) return "image";
  if (OTHER.test(name)) return "other";
  if (REASONING.test(name)) return "reasoning";
  return "chat";
}
