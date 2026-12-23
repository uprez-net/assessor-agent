import { describe, expect, test } from "bun:test";
import type { ApiKeySource } from "@aa/core";
import { listingKey } from "#src/model/choice.ts";

/**
 * The key a model listing is sent with (#267): a variable named by `--key-env` is read only when
 * its name passes `ApiKeyEnvVar`, so an `AA_` variable never reaches a provider.
 */
const env = { AA_SYNTHETIC_SECRET: "synthetic-aa-value", SYNTHETIC_KEY: "synthetic-key-value" };
const fromEnv = (variable: string) => ({ from: "env", variable }) as ApiKeySource;

describe("listingKey", () => {
  test("reads a variable whose name is allowed", () => {
    expect(listingKey(fromEnv("SYNTHETIC_KEY"), null, env)?.reveal()).toBe("synthetic-key-value");
  });

  test("never reads an AA_ variable, so no listing is sent with its value", () => {
    expect(listingKey(fromEnv("AA_SYNTHETIC_SECRET"), null, env)).toBeNull();
  });

  test("never reads a name that is not a variable name", () => {
    expect(listingKey(fromEnv("synthetic key"), null, env)).toBeNull();
  });
});
