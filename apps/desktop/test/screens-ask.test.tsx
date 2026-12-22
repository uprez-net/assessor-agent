import { describe, expect, test } from "bun:test";
import { CORRECTION_LABEL } from "@aa/core";
import { renderToStaticMarkup } from "react-dom/server";
import { recall, reportOf } from "#src/screens/ask/ask.ts";
import { Conversation } from "#src/screens/ask/Conversation.tsx";
import { SearchHits } from "#src/screens/ask/SearchHits.tsx";
import { AppContext } from "#src/shell/context.ts";
import { AppController } from "#src/state/controller.ts";
import { fakeTransport, memoryStorage, settle } from "./support.ts";

const ENGAGEMENT = "01a296a5-65be-77f4-8108-b822e0599c1d";
const CHUNK = "01a296a5-65be-77f4-8108-b822e0599c2e";
const CITATION = {
  span: { chunkId: CHUNK, start: 0, end: 9, quote: "MFA is on" },
  file: "policies/access.md",
  sourceLocation: {
    path: "policies/access.md",
    entryPath: ["notice.eml", "row.csv"],
    cellRange: "A3:C3",
  },
};
/** A report as `aa ask --json` prints it; an answer comes in parts, each with its quotes (#273). */
const report = (status: string, answer?: string) => ({
  engagementId: ENGAGEMENT,
  status,
  ...(answer !== undefined && { answer, parts: [{ text: answer, citations: [CITATION] }] }),
  ...(status === "unsupported" && { reasonCodes: ["invalid-quote"] }),
  citations: answer === undefined ? [] : [CITATION],
  spans: 4,
  model: "qwen3:8b",
  promptVersion: "ask@4",
  asOf: "2026-11-30",
});

describe("ask", () => {
  test("reports are read with aa ask's own schema; anything else is not a report", () => {
    expect(reportOf(report("answered", "Yes."))?.status).toBe("answered");
    expect(reportOf({ answer: "unchecked words" })).toBeNull();
    for (const status of [
      "failed",
      "no-evidence",
      "no-files",
      "unsupported",
      "insufficient-evidence",
    ])
      expect(reportOf(report(status))?.status as string).toBe(status);
  });

  test("Up and Down walk the questions asked; past the newest the box is empty", () => {
    const asked = ["one", "two"];
    expect(recall(asked, 2, -1)).toEqual({ at: 1, text: "two" });
    expect(recall(asked, 0, -1)).toEqual({ at: 0, text: "one" });
    expect(recall(asked, 1, 1)).toEqual({ at: 2, text: "" });
  });

  test("a turn shows at once and its answer once the reply comes; lock clears it all", async () => {
    const transport = fakeTransport();
    transport.reply = (request) =>
      request.request === "ask"
        ? [
            {
              event: "result",
              actionId: "ask",
              title: "Ask",
              data: report("answered", "Yes, MFA is on."),
            },
          ]
        : [];
    const app = new AppController(transport, memoryStorage());
    const asked = app.ask("Is MFA on?", "2026-12-21");
    expect(app.state.get().conversation).toMatchObject([{ question: "Is MFA on?", pending: true }]);
    await asked;
    expect(transport.sent.at(-1)).toMatchObject({
      request: "ask",
      question: "Is MFA on?",
      asOf: "2026-12-21",
    });
    expect(app.state.get().conversation[0]).toMatchObject({ pending: false });
    transport.line({ event: "locked", reason: "idle" });
    await settle();
    expect(app.state.get().conversation).toEqual([]);
  });

  test("an answered turn shows its quotes; a refused one says why and shows no words of it", () => {
    const app = new AppController(fakeTransport(), memoryStorage());
    app.state.set((state) => ({
      ...state,
      conversation: [
        {
          id: 1,
          question: "Is MFA on?",
          report: report("answered", "Yes, MFA is on."),
          errors: [],
          pending: false,
        },
        { id: 2, question: "Backups?", report: report("unsupported"), errors: [], pending: false },
        {
          id: 3,
          question: "Archives?",
          report: report("insufficient-evidence"),
          errors: [],
          pending: false,
        },
        {
          id: 4,
          question: "Was the draft screened?",
          report: {
            ...report("unsupported"),
            reasonCodes: ["screened-answer", "screened-evidence"],
          },
          errors: [],
          pending: false,
        },
        {
          id: 5,
          question: "Did the model respond?",
          report: report("failed"),
          errors: [],
          pending: false,
        },
      ],
    }));
    const html = renderToStaticMarkup(
      <AppContext.Provider value={app}>
        <Conversation />
      </AppContext.Provider>,
    );
    expect(html).toContain("Yes, MFA is on.");
    expect(html).toContain("policies/access.md");
    expect(html).toContain("notice.eml");
    expect(html).toContain("row.csv");
    expect(html).toContain("cells A3:C3");
    expect(html).toContain("1 verified quote ·");
    expect(html).toContain("A citation did not match the evidence sent to the model");
    expect(html).toContain("The retrieved evidence does not answer this question");
    expect(html).toContain("The draft was flagged by answer screening");
    expect(html).toContain("A cited passage was flagged by evidence screening");
    expect(html).toContain("Check the model configuration");
    expect(html).toContain("Clear conversation");
    expect(html).toContain("Assessment cutoff (optional)");
    expect(html).toContain("Judged as of 2026-11-30.");
  });

  test("a partial answer shows its parts, the code's correction, what is not shown, and why parts are missing", () => {
    const app = new AppController(fakeTransport(), memoryStorage());
    const correction =
      "POL-001 is marked approved. Its review date is 2026-01-10, overdue as of 2026-11-30.";
    const partial = {
      ...report("partial", "MFA is on."),
      parts: [
        { text: "MFA is on.", citations: [CITATION] },
        { text: "The policy is current.", citations: [CITATION], correction },
      ],
      notShown: ["who approved the policy"],
      dropped: 1,
      reasonCodes: ["invalid-quote"],
    };
    app.state.set((state) => ({
      ...state,
      conversation: [{ id: 1, question: "MFA?", report: partial, errors: [], pending: false }],
    }));
    const html = renderToStaticMarkup(
      <AppContext.Provider value={app}>
        <Conversation />
      </AppContext.Provider>,
    );
    expect(html).toContain("The policy is current.");
    expect(html).toContain(`${CORRECTION_LABEL}: </span>${correction}`);
    expect(html).toContain("who approved the policy");
    expect(html).toContain("Part of the answer was withheld");
  });
});

describe("search", () => {
  test("hits are ranked with where they are; keyword-only search says so", () => {
    const html = renderToStaticMarkup(
      <SearchHits
        data={{
          engagementId: ENGAGEMENT,
          mode: "keyword",
          keywordOnly: "requested",
          backend: "fts5",
          match: "all",
          indexed: 0,
          embedded: 0,
          hits: [
            {
              path: "policies/access.md",
              lineStart: 3,
              lineEnd: 4,
              chunkId: CHUNK,
              fileId: "01a296a5-65be-77f4-8108-b822e0599c3f",
              score: 1.23456,
              spans: [],
              excerpt: "MFA is on for every admin",
            },
          ],
        }}
      />,
    );
    expect(html).toContain("Keyword search only");
    expect(html).toContain("MFA is on for every admin");
    expect(html).toContain("lines 3-4");
    expect(html).toContain("1.235");
  });

  test("a report it cannot read is still drawn, as facts", () => {
    expect(renderToStaticMarkup(<SearchHits data={{ odd: 1 }} />)).toContain("Odd");
  });
});
