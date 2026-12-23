import { describe, expect, test } from "bun:test";
import {
  type GuiPrompt,
  ModelProvider,
  SETUP_DONE_TITLE,
  SETUP_MOVES,
  SETUP_STEP_TITLES,
} from "@aa/core";
import { HOSTED_SETUP_NOTE, PROVIDER_CARDS } from "@aa/ui/pure";
import fc from "fast-check";
import { renderToStaticMarkup } from "react-dom/server";
import { Overlays } from "#src/kit/Overlays.tsx";
import { EMPTY_FORM, formFromSetup } from "#src/screens/home/new-engagement.ts";
import { columnsOf, factsOf, labelOf, rowsOf } from "#src/screens/result.ts";
import { SetupScreen } from "#src/screens/SetupScreen.tsx";
import { providerGroups } from "#src/screens/setup/ProviderCards.tsx";
import { SetupQuestion, StepFinding, StepRail } from "#src/screens/setup/SetupParts.tsx";
import {
  isMovePrompt,
  isProviderPrompt,
  isServerAddressPrompt,
  isSummaryPrompt,
  moveButtons,
  questionStepOf,
  RESULT_LOOK,
  resultOf,
  stepState,
} from "#src/screens/setup/setup-view.ts";
import { setupBlocks, setupStepOf } from "#src/screens/setup-progress.ts";
import { AppContext } from "#src/shell/context.ts";
import type { LogEntry } from "#src/state/app-state.ts";
import { AppController } from "#src/state/controller.ts";
import { fakeTransport, memoryStorage } from "./support.ts";

const entry = (id: number, title?: string): LogEntry => ({
  id,
  title,
  text: "t",
  tone: "plain",
  at: 0,
});

describe("command results drawn from --json", () => {
  test("a list of records is a table with every key; plain fields are facts", () => {
    const data = {
      count: 2,
      items: [
        { ismId: "ISM-1", outcome: "met" },
        { ismId: "ISM-2", note: "x" },
      ],
    };
    expect(rowsOf(data)).toHaveLength(2);
    expect(columnsOf(rowsOf(data) ?? [])).toEqual(["ismId", "outcome", "note"]);
    expect(factsOf(data)).toEqual([["Count", "2"]]);
    expect(labelOf("assessmentDate")).toBe("Assessment date");
  });
  test("nothing in a record is dropped: every key is a column", () => {
    fc.assert(
      fc.property(
        fc.array(fc.dictionary(fc.string({ minLength: 1 }), fc.jsonValue()), { minLength: 1 }),
        (rows) => {
          const columns = new Set(columnsOf(rows));
          for (const row of rows)
            for (const key of Object.keys(row)) expect(columns.has(key)).toBe(true);
        },
      ),
    );
  });
});

describe("first-run setup", () => {
  test("the step is the newest block titled with a step since setup began", () => {
    const log = [entry(1, "Model server"), entry(2, "Welcome"), entry(3), entry(4, "Model server")];
    expect(setupStepOf(log, 1)).toBe("server");
    expect(setupStepOf(log, 4)).toBeNull();
    expect(setupBlocks(log, 1).map((e) => e.id)).toEqual([2, 4]);
  });
  test("the screen names every step of aa setup and says nothing leaves but model calls", () => {
    const app = new AppController(fakeTransport(), memoryStorage());
    const html = renderToStaticMarkup(
      <AppContext.Provider value={app}>
        <SetupScreen />
      </AppContext.Provider>,
    );
    for (const title of Object.values(SETUP_STEP_TITLES)) expect(html).toContain(title);
    expect(html).toContain(
      "Nothing leaves this computer except calls to the model server you choose",
    );
    expect(html).toContain("Load answers from file");
  });
});

describe("setup in its own pane, step by step (#260)", () => {
  const move = (promptId: number, title: string, values: string[]): GuiPrompt => ({
    promptId,
    kind: "select",
    title,
    choices: values.map((value) => ({ value, label: `Label ${value}` })),
    initial: values[0],
  });
  const providers: GuiPrompt = {
    promptId: 5,
    kind: "select",
    title: "Model server",
    choices: ModelProvider.options.map((value) => ({ value, label: value })),
    initial: "llama-cpp",
  };
  const draw = (prompt: GuiPrompt, onCreate = () => {}) =>
    renderToStaticMarkup(
      <SetupQuestion prompt={prompt} onAnswer={() => {}} onPicked={() => {}} onCreate={onCreate} />,
    );

  test("the move after a step is footer buttons in the flow's words, not a dialog", () => {
    const prompt = move(1, "Model server checked", [
      SETUP_MOVES.continue,
      SETUP_MOVES.again,
      SETUP_MOVES.back,
      SETUP_MOVES.leave,
    ]);
    expect(isMovePrompt(prompt)).toBe(true);
    expect(isProviderPrompt(prompt)).toBe(false);
    const html = draw(prompt);
    expect(html).not.toContain("<dialog");
    expect(html).toContain('class="setup-footer"');
    for (const value of Object.values(SETUP_MOVES).filter((v) => v !== "create"))
      expect(html).toContain(`>Label ${value}</button>`);
    expect(moveButtons(prompt).map((b) => b.primary)).toEqual([true, false, false, false]);
    expect(moveButtons(prompt).map((b) => b.icon)).toEqual([
      "chevron-right",
      "refresh",
      "chevron-left",
      "close",
    ]);
  });

  test("other questions are inline fields with Continue and Back", () => {
    const text = draw({ promptId: 2, kind: "text", title: "Base URL of the server" });
    expect(text).not.toContain("<dialog");
    expect(text).toContain(">Base URL of the server</label>");
    expect(text).toContain(">Continue</button>");
    expect(text).toContain(">Back</button>");
    const list = draw({
      promptId: 3,
      kind: "select",
      title: "Chat model (2 offered)",
      choices: [
        { value: "a", label: "a" },
        { value: "b", label: "b" },
      ],
    });
    expect(list).toContain("Chat model (2 offered)</legend>");
    expect(list).toContain(">Continue</button>");
  });

  test("a model question named like a move or a provider, with its own entry, stays a question", () => {
    const named = (value: string) => ({ value, label: value });
    const models = (choices: string[]): GuiPrompt => ({
      promptId: 4,
      kind: "select",
      title: "Chat model (1 offered)",
      choices: choices.map(named),
      custom: "Type another name",
    });
    expect(isMovePrompt(models([SETUP_MOVES.continue]))).toBe(false);
    expect(isProviderPrompt(models(["ollama"]))).toBe(false);
  });

  test("an open question names its own step, before that step has written anything", () => {
    const ask = (title: string, kind: GuiPrompt["kind"] = "select"): GuiPrompt => ({
      promptId: 5,
      kind,
      title,
    });
    expect(questionStepOf(ask("Model server"))).toBe("server");
    expect(questionStepOf(ask("Base URL of the server", "text"))).toBe("server");
    expect(questionStepOf(ask("Chat model (2 offered)"))).toBe("models");
    expect(questionStepOf(ask("Embeddings model"))).toBe("models");
    expect(questionStepOf(ask(SETUP_DONE_TITLE))).toBe("summary");
    expect(questionStepOf(ask("Model server checked"))).toBeNull();
    // Only the address question's answer is kept as the server's address, never a model name.
    expect(isServerAddressPrompt(ask("Base URL of the server", "text"))).toBe(true);
    expect(isServerAddressPrompt(ask("Chat model (optional)", "text"))).toBe(false);
  });

  test("the model server is two groups of cards; a hosted card needs no address", () => {
    expect(isProviderPrompt(providers)).toBe(true);
    const groups = providerGroups(ModelProvider.options);
    expect(groups.map((g) => g.title)).toEqual([
      "On this computer or your network",
      "Hosted services, NC engagements only",
    ]);
    expect(groups[0]?.providers).toEqual(["llama-cpp", "ollama", "vllm", "openai-compatible"]);
    expect(groups[1]?.providers).toEqual([
      "openai",
      "anthropic",
      "gemini",
      "openrouter",
      "vercel-gateway",
    ]);
    const html = draw(providers);
    for (const provider of ModelProvider.options) {
      expect(html).toContain(`data-provider="${provider}"`);
      expect(html).toContain(PROVIDER_CARDS[provider].name);
      expect(html).toContain(PROVIDER_CARDS[provider].description.replaceAll("'", "&#x27;"));
    }
    expect(html.split(HOSTED_SETUP_NOTE).length - 1).toBe(5);
    expect(html).not.toContain("Base URL");
    // Only the providers the flow offers are drawn: the terminal's list without --allow-hosted.
    const local = providerGroups(["llama-cpp", "ollama"]);
    expect(local.map((g) => g.id)).toEqual(["network"]);
  });

  test("each finding shows Passed, Needs attention, Failed or Not contacted in words and an icon", () => {
    expect(resultOf("success")).toBe("passed");
    expect(resultOf("warning")).toBe("attention");
    expect(resultOf("error")).toBe("failed");
    expect(resultOf("info")).toBe("skipped");
    expect(resultOf("plain")).toBeNull();
    const shown = (tone: LogEntry["tone"]) =>
      renderToStaticMarkup(
        <StepFinding
          entry={{ id: 1, title: "Model server", text: "found", tone, at: 0 }}
          step="server"
          provider="ollama"
        />,
      );
    expect(shown("success")).toContain("Passed");
    expect(shown("success")).not.toContain("What to do next");
    const failed = shown("error");
    expect(failed).toContain("Failed");
    expect(failed).toContain("What to do next");
    expect(failed).toContain("section &quot;Ollama&quot;");
    expect(failed).toContain("Check again");
    expect(shown("warning")).toContain("Needs attention");
    expect(shown("info")).toContain("Not contacted");
    expect(shown("plain")).not.toContain("data-tone");
    for (const result of Object.values(RESULT_LOOK)) expect(result.words).not.toBe("");
  });

  test("the rail marks done, current and to-do steps with icons and words", () => {
    expect(stepState("welcome", "models", false)).toBe("done");
    expect(stepState("models", "models", false)).toBe("current");
    expect(stepState("summary", "models", false)).toBe("todo");
    expect(stepState("summary", "models", true)).toBe("done");
    const html = renderToStaticMarkup(<StepRail current="models" ended={false} />);
    expect(html).toContain('aria-current="step"');
    expect(html).toContain(", done</span>");
    expect(html).toContain(", current step</span>");
    expect(html).toContain(", to do</span>");
  });

  test("the summary offers Create your first engagement first", () => {
    const prompt = move(4, SETUP_DONE_TITLE, [SETUP_MOVES.continue, SETUP_MOVES.back]);
    expect(isSummaryPrompt(prompt)).toBe(true);
    const html = draw(prompt);
    expect(html.indexOf("Create your first engagement")).toBeLessThan(
      html.indexOf("Label continue"),
    );
    expect(html).toMatch(/<button[^>]*data-variant="default"[^>]*><svg/);
  });

  test("the wizard starts from setup's provider, at NC for a hosted one", () => {
    expect(formFromSetup({})).toEqual(EMPTY_FORM);
    const hosted = formFromSetup({ provider: "gemini" });
    expect(hosted.classification).toBe("NC");
    expect(hosted.provider).toBe("gemini");
    expect(hosted.endpoint).toBe("");
    const local = formFromSetup({ provider: "ollama", endpoint: "http://10.0.0.5:11434/v1" });
    expect(local.classification).toBe(EMPTY_FORM.classification);
    expect(local.endpoint).toBe("http://10.0.0.5:11434/v1");
    const compatible = formFromSetup({
      provider: "openai-compatible",
      endpoint: "http://10.0.0.9:8000/v1",
    });
    expect(compatible.classification).toBe("NC");
    expect(compatible.baseUrl).toBe("http://10.0.0.9:8000/v1");
  });

  test("while setup runs on its screen, its questions are not drawn as dialogs", () => {
    const transport = fakeTransport();
    const app = new AppController(transport, memoryStorage());
    transport.line({ event: "prompt", prompt: move(9, "Start setup", ["continue", "back"]) });
    const overlays = () =>
      renderToStaticMarkup(
        <AppContext.Provider value={app}>
          <Overlays />
        </AppContext.Provider>,
      );
    expect(overlays()).toContain("<dialog");
    app.ui.set((ui) => ({ ...ui, screen: "setup", inlineSetup: true }));
    expect(overlays()).not.toContain("<dialog");
    app.ui.set((ui) => ({ ...ui, screen: "home" }));
    expect(overlays()).toContain("<dialog");
  });
});
