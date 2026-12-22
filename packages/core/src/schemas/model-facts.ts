import { z } from "zod";

const Tokens = z.int().positive().max(100_000_000);

/**
 * The limits and request options of one model that the client and the agent use (`facts` of a
 * `ModelEndpoint`, recorded when the model is picked from a list). Each is optional: unknown means
 * the provider registry's default applies.
 */
export const ModelFacts = z.strictObject({
  contextWindow: Tokens.optional(),
  maxOutputTokens: Tokens.optional(),
  supportsJsonSchema: z.boolean().optional(),
  supportsSeed: z.boolean().optional(),
  supportsTemperature: z.boolean().optional(),
  embeddingDimensions: z.int().positive().max(65_536).optional(),
  matryoshka: z.boolean().optional(),
});
export type ModelFacts = z.infer<typeof ModelFacts>;
