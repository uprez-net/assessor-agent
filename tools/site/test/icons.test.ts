import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { icons } from "#src/icons.ts";

const FOLDER = join(import.meta.dir, "..", "icons");

test("every drawing holds only shapes and is used by the site's code", async () => {
  const code = await Promise.all(
    [...new Bun.Glob("src/**/*.ts").scanSync(join(import.meta.dir, ".."))].map((path) =>
      Bun.file(join(import.meta.dir, "..", path)).text(),
    ),
  );
  for (const file of readdirSync(FOLDER, { recursive: true, encoding: "utf8" })) {
    if (!file.endsWith(".svg")) continue;
    const name = file.replace(/^.*[\\/]|\.svg$/g, "");
    expect(readFileSync(join(FOLDER, file), "utf8")).not.toMatch(
      /<(?!\/|svg|title|path|circle|rect|line|polyline|ellipse)|\son\w+=|href/,
    );
    expect(code.join("\n")).toMatch(new RegExp(`"${name}"|\\b${name}: "`));
    expect(icons(name).text).toContain("<svg");
  }
});

test("an icon that does not exist stops the build", () => {
  expect(() => icons("no-such-icon")).toThrow("no icon named no-such-icon");
  expect(icons().text).toBe("");
});
