import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { compile } from "tailwindcss";
import { REPO_ROOT } from "#src/run.ts";
import { classCandidates, compileStylesheet } from "#src/tailwind.ts";

const STYLES = join(REPO_ROOT, "apps", "desktop", "src", "styles");
const SHEETS = ["app", "layout", "kit", "look", "screens", "setup"];

/** The class names the app's own sheets define. */
const ownClasses = (): string[] =>
  SHEETS.flatMap((sheet) => {
    const css = readFileSync(join(STYLES, `${sheet}.css`), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    return [...css.matchAll(/\.([a-z][\w-]*)/g)].map((match) => match[1] as string);
  });

describe("the desktop stylesheet (decision 0013, #292)", () => {
  test("class names are found in plain, conditional and joined strings", () => {
    const found = classCandidates(
      'className={cn("min-h-9 px-2.5", on && "data-[state=on]:bg-background", `hover:bg-primary/85`)}',
    );
    for (const name of [
      "min-h-9",
      "px-2.5",
      "data-[state=on]:bg-background",
      "hover:bg-primary/85",
    ])
      expect(found).toContain(name);
  });

  test("compiles the classes the components use, and shadcn's names point at the app's tokens", async () => {
    const css = await compileStylesheet(REPO_ROOT, join(STYLES, "index.css"));
    expect(css).toContain(".bg-primary {");
    expect(css).toContain("background-color: var(--primary);");
    expect(css).toContain('[data-theme="dark"]');
    expect(css).not.toContain("@import");
  });

  test("no class of the app's own sheets is also a Tailwind utility", async () => {
    const utilities = await compile("@tailwind utilities;");
    const empty = utilities.build([]);
    const own = [...new Set(ownClasses())];
    expect(own.length).toBeGreaterThan(100);
    const clashes: string[] = [];
    let before = empty;
    for (const name of own) {
      const after = utilities.build([name]);
      if (after !== before) clashes.push(name);
      before = after;
    }
    expect(clashes).toEqual([]);
  });
});
