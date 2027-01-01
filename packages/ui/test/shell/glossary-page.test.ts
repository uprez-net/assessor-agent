import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { GLOSSARY } from "#src/shell/glossary.ts";

const PAGE = resolve(import.meta.dir, "..", "..", "..", "..", "docs", "glossary.md");

test("docs/glossary.md gives each of the app's words the app's own meaning", async () => {
  const page = await Bun.file(PAGE).text();
  for (const { term, means } of GLOSSARY) expect(page).toContain(`## ${term}\n\n${means}\n`);
});
