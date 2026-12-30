import { describe, expect, test } from "bun:test";
import type { FieldValues } from "@aa/core";
import type { RepositoryFile } from "@aa/llm";
import { documentForm } from "#src/connectors/choose-documents.ts";

const file = (path: string): RepositoryFile => ({ path, blob: "a".repeat(40), sizeBytes: 10 });
const docs = Array.from({ length: 450 }, (_, n) => file(`docs/d-${n}.md`));

/** The form's values as it opens. */
const asOpened = (files: readonly RepositoryFile[]): FieldValues =>
  Object.fromEntries(
    documentForm(files, docs).fields.flatMap((field) =>
      field.kind === "toggle" ? [[field.name, field.initial === true]] : [],
    ),
  );

describe("documentForm", () => {
  test("a large repository's form is accepted as it opens, with the profile of the code", () => {
    const files = [...docs, file("src/main.ts")];
    const chosen = documentForm(files, docs).chosen(asOpened(files));
    expect(chosen).toMatchObject({ profile: true });
    expect(typeof chosen !== "string" && chosen.files).toHaveLength(199);
  });

  test("without code there is no profile, and a part takes the most one import does", () => {
    const chosen = documentForm(docs, docs).chosen(asOpened(docs));
    expect(chosen).toMatchObject({ profile: false });
    expect(typeof chosen !== "string" && chosen.files).toHaveLength(200);
  });
});
