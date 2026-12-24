import {
  type CheckStatus,
  ModelEndpointUrl,
  type ModelInfo,
  type ModelName,
  ModelName as ModelNameSchema,
  ModelProvider,
  modelsForRole,
  SETUP_DONE_TITLE,
  SETUP_MOVES,
  SETUP_QUESTION_TITLES,
  type SetupAnswers,
} from "@aa/core";
import { providerProfile } from "@aa/llm";
import type { Choice, ShellStore, Tone } from "@aa/ui";
import { renderDoctorText } from "#src/doctor/render.ts";
import type { DoctorCheck, DoctorReport } from "#src/doctor/report.ts";
import { doctorDepsOf } from "#src/doctor/run.ts";
import { providerHint } from "#src/model/explain.ts";
import { modelChoice } from "#src/model/offered.ts";
import {
  checkInstall,
  checkServer,
  checkSetupKeychain,
  DEFAULT_PROVIDER,
  installedAt,
  resolveServer,
  type ServerCheck,
} from "#src/setup/checks.ts";
import { failureGuides, renderSetupText } from "#src/setup/report.ts";
import { setupReport } from "#src/setup/run.ts";
import {
  type SetupEvent,
  type SetupProgress,
  STEP_TITLES,
  setupRunning,
  startSetup,
  stepLabel,
  stepOf,
  stepSetup,
} from "#src/setup/steps.ts";
import { type ActionContext, errorText } from "#src/tui/action.ts";
import { VERSION } from "#src/version.ts";

/** How the guided setup starts: the answers given ahead, `--allow-hosted`, and its last offer. */
export interface GuidedSetup {
  readonly answers: SetupAnswers;
  readonly allowHosted: boolean;
  /** True when it runs first (`aa setup`): the summary offers to create an engagement. */
  readonly offerCreate: boolean;
}

/** How it ended: create an engagement next, finished, or left before the end. */
export type SetupOutcome = "create" | "finished" | "left";

/** What the steps have found so far; each step fills its part. */
interface Found {
  answers: SetupAnswers;
  server: ServerCheck | null;
  chatModel: ModelName | null;
  embeddingsModel: ModelName | null;
  keychain: DoctorCheck | null;
  doctor: DoctorReport | null;
  create: boolean;
}

const { continue: CONTINUE, again: AGAIN, back: BACK, leave: LEAVE, create: CREATE } = SETUP_MOVES;

const show = (store: ShellStore, title: string, text: string, tone: Tone = "plain") =>
  void store.append({ kind: "output", title, text, tone });

/**
 * A check's tone (#260): passed (success), needs attention (warning), failed (error), or not
 * checked at all (info, a hosted provider). The desktop app shows it in words and an icon.
 */
export const checkTone = (status: CheckStatus | "attention"): Tone =>
  status === "ok"
    ? "success"
    : status === "failed"
      ? "error"
      : status === "skipped"
        ? "info"
        : "warning";

/** The move after a step: on, again (the same step), back, or leave; Esc goes back. */
async function move(
  store: ShellStore,
  title: string,
  extra: readonly Choice[] = [],
): Promise<SetupEvent | null> {
  const answer = await store.ask({
    kind: "select",
    title,
    choices: [
      { value: CONTINUE, label: "Continue" },
      ...extra,
      { value: BACK, label: "Back" },
      { value: LEAVE, label: "Leave setup", hint: "run aa setup again at any time" },
    ],
    initial: CONTINUE,
  });
  if (!answer.ok || answer.value === BACK) return { kind: "back" };
  if (answer.value === LEAVE) return { kind: "leave" };
  if (answer.value === CREATE) return { kind: "next" };
  return answer.value === AGAIN ? null : { kind: "next" };
}

async function welcome(context: ActionContext): Promise<SetupEvent | null> {
  show(
    context.store,
    STEP_TITLES.welcome,
    [
      `Assessor Agent ${VERSION}, installed in ${installedAt()}.`,
      "Nothing leaves this machine: aa has no telemetry, and looks for updates only when you ask with /update.",
      "Its third-party licences are listed in LICENCES.md in the install folder.",
      "Setup checks the model server, the models, the OS keychain and the installation. It stores nothing: you record the choices when you create an engagement.",
    ].join("\n"),
  );
  return move(context.store, "Start setup");
}

/** The provider (hosted ones only with `--allow-hosted`), its base URL, then a reachability check. */
async function server(context: ActionContext, found: Found, allowHosted: boolean) {
  const { store } = context;
  const providers = ModelProvider.options.filter(
    (provider) => allowHosted || providerProfile(provider).base.kind !== "pinned",
  );
  const picked = await store.ask({
    kind: "select",
    title: SETUP_QUESTION_TITLES.provider,
    choices: providers.map((value) => ({ value, label: value, hint: providerHint(value) })),
    initial: found.answers.provider ?? DEFAULT_PROVIDER,
  });
  const provider = picked.ok ? ModelProvider.safeParse(picked.value) : null;
  if (provider === null || !provider.success) return { kind: "back" } as const;
  const base = providerProfile(provider.data).base;
  let endpoint = base.kind === "pinned" ? base.url : undefined;
  if (endpoint === undefined) {
    const typed = await store.ask({
      kind: "text",
      title: SETUP_QUESTION_TITLES.serverAddress,
      initial: found.answers.endpoint ?? (base.kind === "default" ? base.url : ""),
      validate: (value) =>
        ModelEndpointUrl.safeParse(value.trim()).success
          ? undefined
          : "an http(s) URL, such as http://127.0.0.1:8080/v1",
    });
    if (!typed.ok || typeof typed.value !== "string") return { kind: "back" } as const;
    endpoint = typed.value.trim();
  }
  const answers = {
    ...found.answers,
    provider: provider.data,
    endpoint: ModelEndpointUrl.parse(endpoint),
  };
  const choice = resolveServer(answers, allowHosted);
  if (!choice.ok) {
    show(store, STEP_TITLES.server, errorText(choice.error), "warning");
    return null;
  }
  found.answers = answers;
  // A hosted provider is not contacted by setup, so it is not said to be asked.
  if (!choice.value.hosted)
    context.work.stage(`Asking ${new URL(choice.value.endpoint).host} which models it offers`);
  found.server = await checkServer(choice.value, context.deps.env);
  const { status, detail } = found.server;
  show(
    store,
    STEP_TITLES.server,
    status === "failed"
      ? `${detail}\nStart the server (MODEL-SETUP.md), then check again; you can also go on and set it up later.`
      : detail,
    checkTone(status),
  );
  return move(store, "Model server checked", [{ value: AGAIN, label: "Check again" }]);
}

/**
 * One role's model: from the models the server lists for the role when it lists any, as a list to
 * filter with each one's kind, context and size, and a choice to type another name; else typed
 * (empty: choose later).
 */
async function model(
  store: ShellStore,
  title: string,
  offered: readonly ModelInfo[],
  current: ModelName | null,
): Promise<ModelName | null | undefined> {
  if (offered.length > 0) {
    const answer = await store.ask({
      kind: "select",
      title: `${title} (${offered.length} offered)`,
      message: "Type to filter.",
      choices: offered.map((one) => modelChoice(one, current ?? undefined)),
      initial: current ?? offered[0]?.id,
      custom: "Type another name…",
    });
    const chosen = answer.ok && typeof answer.value === "string" ? answer.value : null;
    return chosen === null ? undefined : ModelNameSchema.parse(chosen);
  }
  const typed = await store.ask({
    kind: "text",
    title: `${title} (leave empty to choose later)`,
    initial: current ?? "",
    validate: (value) =>
      value.trim() === "" || ModelNameSchema.safeParse(value.trim()).success
        ? undefined
        : "not a model name",
  });
  if (!typed.ok || typeof typed.value !== "string") return undefined;
  return typed.value.trim() === "" ? null : ModelNameSchema.parse(typed.value.trim());
}

async function models(context: ActionContext, found: Found): Promise<SetupEvent | null> {
  const offered = found.server?.models ?? [];
  const { chatModel, embeddingsModel } = SETUP_QUESTION_TITLES;
  const chatOffered = modelsForRole(offered, "chat");
  const chat = await model(context.store, chatModel, chatOffered, found.chatModel);
  if (chat === undefined) return { kind: "back" };
  const embeddingsOffered = modelsForRole(offered, "embeddings");
  const embeddings = await model(
    context.store,
    embeddingsModel,
    embeddingsOffered,
    found.embeddingsModel,
  );
  if (embeddings === undefined) return null;
  found.chatModel = chat;
  found.embeddingsModel = embeddings;
  show(
    context.store,
    STEP_TITLES.models,
    `chat: ${chat ?? "choose later"}\nembeddings: ${embeddings ?? "choose later"}`,
  );
  return move(context.store, "Models chosen");
}

async function keychain(context: ActionContext, found: Found): Promise<SetupEvent | null> {
  context.work.stage("Asking the OS keychain");
  found.keychain = await checkSetupKeychain(context.deps);
  show(
    context.store,
    STEP_TITLES.keychain,
    `${found.keychain.status}: ${found.keychain.detail}`,
    checkTone(found.keychain.status),
  );
  return move(context.store, "Keychain checked", [{ value: AGAIN, label: "Check again" }]);
}

async function check(context: ActionContext, found: Found): Promise<SetupEvent | null> {
  context.work.stage("Running aa doctor --offline");
  found.doctor = await checkInstall(doctorDepsOf(context.deps), context.dataRoot);
  const failures = failureGuides(found.doctor);
  show(
    context.store,
    STEP_TITLES.check,
    [renderDoctorText(found.doctor, false).trimEnd(), ...failures].join("\n"),
    checkTone(
      failures.length > 0
        ? "failed"
        : found.doctor.checks.every((one) => one.status === "ok" || one.status === "skipped")
          ? "ok"
          : "attention",
    ),
  );
  return move(context.store, "Installation checked", [{ value: AGAIN, label: "Check again" }]);
}

async function summary(context: ActionContext, found: Found, offerCreate: boolean) {
  const { server: checked, keychain: key, doctor } = found;
  if (checked === null || key === null || doctor === null) return { kind: "back" } as const;
  const report = setupReport({
    server: checked,
    chatModel: found.chatModel,
    embeddingsModel: found.embeddingsModel,
    keychain: key,
    doctor,
  });
  show(context.store, STEP_TITLES.summary, renderSetupText(report).trimEnd());
  const extra = offerCreate ? [{ value: CREATE, label: "Create an engagement now" }] : [];
  const answer = await context.store.ask({
    kind: "select",
    title: SETUP_DONE_TITLE,
    choices: [...extra, { value: CONTINUE, label: "Finish" }, { value: BACK, label: "Back" }],
    initial: extra.length > 0 ? CREATE : CONTINUE,
  });
  if (!answer.ok || answer.value === BACK) return { kind: "back" } as const;
  found.create = answer.value === CREATE;
  return { kind: "next" } as const;
}

async function runStep(
  context: ActionContext,
  progress: SetupProgress,
  found: Found,
  setup: GuidedSetup,
): Promise<SetupEvent | null> {
  switch (stepOf(progress)) {
    case "welcome":
      return welcome(context);
    case "server":
      return server(context, found, setup.allowHosted);
    case "models":
      return models(context, found);
    case "keychain":
      return keychain(context, found);
    case "check":
      return check(context, found);
    case "summary":
      return summary(context, found, setup.offerCreate);
  }
}

/**
 * `aa setup` on screen (P13-T2): the six steps in dialogs of the app, each shown in the header
 * as "2 of 6 · Model server". Back and Esc return a step; Leave stops at once, and running it
 * again starts over with the values found then. It stores nothing.
 */
export async function guidedSetup(
  context: ActionContext,
  setup: GuidedSetup,
): Promise<SetupOutcome> {
  const { store } = context;
  const header = store.get().header;
  const found: Found = {
    answers: setup.answers,
    server: null,
    chatModel: setup.answers.chatModel ?? null,
    embeddingsModel: setup.answers.embeddingsModel ?? null,
    keychain: null,
    doctor: null,
    create: false,
  };
  let progress = startSetup();
  try {
    while (setupRunning(progress) && !context.work.signal.aborted && !store.get().closed) {
      store.set({
        header: { title: "Setup", segments: [{ label: "step", value: stepLabel(progress) }] },
      });
      const event = await runStep(context, progress, found, setup);
      if (event !== null) progress = stepSetup(progress, event);
    }
  } finally {
    store.set({ header });
  }
  if (!progress.finished) return "left";
  return found.create ? "create" : "finished";
}
