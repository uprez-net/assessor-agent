import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { EngagementId } from "@aa/core";
import { renderToStaticMarkup } from "react-dom/server";
import { Walkthrough } from "#src/kit/Walkthrough.tsx";
import { WALKTHROUGH } from "#src/kit/walkthrough.ts";
import { AppContext } from "#src/shell/context.ts";
import { NEEDS_ENGAGEMENT } from "#src/shell/labels.ts";
import { AppController } from "#src/state/controller.ts";
import { fakeTransport, memoryStorage } from "./support.ts";

const ROOT = join(import.meta.dir, "..", "..", "..");
const words = (text: string) => text.replace(/\s+/g, " ");

const guide = await Bun.file(join(ROOT, "docs", "desktop.md")).text();
const steps = guide.slice(
  guide.indexOf("\n## An assessment, step by step"),
  guide.indexOf("\n## Install"),
);

/** The words both apps' screens are made of: a label the guide names is among them. */
async function screenWords(): Promise<string> {
  const texts: string[] = [];
  for (const dir of ["apps/desktop/src", "apps/cli/src", "packages/ui/src", "packages/core/src"]) {
    for await (const path of new Bun.Glob("**/*.{ts,tsx}").scan(join(ROOT, dir))) {
      if (!path.endsWith("walkthrough.ts"))
        texts.push(await Bun.file(join(ROOT, dir, path)).text());
    }
  }
  return words(texts.join("\n"));
}

describe("the walkthrough of an assessment (#304)", () => {
  test("the guide has the app's steps, by the same titles and in the same order", () => {
    const titles = [...steps.matchAll(/^### (\d+)\. (.+)$/gm)].map((m) => [Number(m[1]), m[2]]);
    expect(titles).toEqual(WALKTHROUGH.map((step, index) => [index + 1, step.title]));
  });

  test("each step of the guide says what to do, what shows that it worked, and what if not", () => {
    for (const step of steps.split("\n### ").slice(1)) {
      expect(step).toContain("**Do this.**");
      expect(step).toContain("**You should see");
      expect(step).toContain("**If not");
    }
  });

  test("every button, field and screen the guide names is in the app", async () => {
    const inApp = await screenWords();
    const own = /^(Do this\.|You should see|If not[,:]?|not encrypted)$/;
    const named = [...steps.matchAll(/\*\*([^*]+)\*\*/g)]
      .map((match) => words(match[1] ?? ""))
      .filter((label) => !own.test(label));
    expect(named.length).toBeGreaterThan(40);
    expect(named.filter((label) => !inApp.includes(label))).toEqual([]);
  });

  test("the app draws every step with a way to its screen", () => {
    const app = new AppController(fakeTransport(), memoryStorage());
    const draw = () =>
      renderToStaticMarkup(
        <AppContext.Provider value={app}>
          <Walkthrough onGo={() => {}} />
        </AppContext.Provider>,
      );
    const off = (html: string) => html.match(/<button[^>]* disabled=""/g) ?? [];
    for (const step of WALKTHROUGH) expect(draw()).toContain(step.title);
    expect(draw().match(/<button/g)).toHaveLength(WALKTHROUGH.length);
    // With no engagement open, the screens the sidebar holds back are off here too, saying why.
    expect(off(draw())).toHaveLength(
      WALKTHROUGH.filter((step) => NEEDS_ENGAGEMENT.has(step.screen)).length,
    );
    expect(draw()).toContain("Open an engagement first.");
    app.state.set((state) => ({
      ...state,
      engagement: {
        id: EngagementId.parse("01a296a5-65be-77f4-8108-b822e0599c1d"),
        name: "Synthetic",
        classification: "NC",
        ismVersion: "2000.06",
      },
    }));
    expect(off(draw())).toEqual([]);
  });
});
