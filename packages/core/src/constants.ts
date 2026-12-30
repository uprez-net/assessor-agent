import { z } from "zod";

/** Top-level `aa` commands (BUILD-SPEC Appendix B and Amendment A1), plus the sandbox child entry. */
export const CliCommand = z.enum([
  "init",
  "unlock",
  "lock",
  "ingest",
  "controls",
  "search",
  "gaps",
  "map",
  "review",
  "ask",
  "rfi",
  "memory",
  "export",
  "seal",
  "audit",
  "doctor",
  "destroy",
  "model",
  "support",
  "update",
  "__parse",
  "__gui",
]);
export type CliCommand = z.infer<typeof CliCommand>;

/** Model servers and hosted providers (Package decisions; Amendment A1). */
export const ModelProvider = z.enum([
  "llama-cpp",
  "ollama",
  "vllm",
  "openai",
  "anthropic",
  "gemini",
  "openrouter",
  "vercel-gateway",
  "openai-compatible",
]);
export type ModelProvider = z.infer<typeof ModelProvider>;

/** Where evidence can be collected from (Amendment A8; decision 0015), in the order they ship. */
export const Connector = z.enum(["github", "vercel", "aws", "google-cloud", "azure"]);
export type Connector = z.infer<typeof Connector>;

/** What a cloud provider's evidence is about, in the order the assessor is offered it (#303). */
export const CloudCategory = z.enum([
  "identity",
  "logging",
  "network",
  "data",
  "compute",
  "configuration",
]);
export type CloudCategory = z.infer<typeof CloudCategory>;

/** `process.platform` and `process.arch` values of the six release targets. */
export const Platform = z.enum(["linux", "darwin", "win32"]);
export type Platform = z.infer<typeof Platform>;
export const Arch = z.enum(["x64", "arm64"]);
export type Arch = z.infer<typeof Arch>;

/** A release version of `aa` as apps/cli/package.json gives it: `x.y.z`, optionally `-alpha.n`, `-beta.n` or `-rc.n`. */
export const ProductVersion = z
  .string()
  .regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-(?:alpha|beta|rc)\.\d{1,4})?$/);
export type ProductVersion = z.infer<typeof ProductVersion>;

/** Shortest passphrase accepted for a new engagement, in Unicode code points after NFC. */
export const MIN_PASSPHRASE_LENGTH = 12;
