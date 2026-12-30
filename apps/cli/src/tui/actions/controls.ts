import { compareIsmVersions, listControls } from "@aa/controls";
import { Classification, type IsmVersion, RuleSettingName } from "@aa/core";
import { parseIsmId, parseReason } from "#src/commands/controls.ts";
import { changesOf, FILE_HELP, FILE_SETTINGS, setSettings } from "#src/commands/rules.ts";
import { markScope, reportChanges, scopeList } from "#src/controls/engagement.ts";
import { renderControlsText, renderPinnedDiffText, renderScopeText } from "#src/controls/render.ts";
import { parseDate, parsedBy, parseIsmVersion } from "#src/options.ts";
import { renderSettingsText } from "#src/rules/render.ts";
import { type FieldFacts, report, showError, type TuiAction, textOf } from "#src/tui/action.ts";
import { opened } from "#src/tui/actions/opened.ts";
import { parsedField, releaseField, requiredField } from "#src/tui/fields.ts";

const GROUP = "Controls and rules";

const CLASSES = Classification.options.map((value) => ({ value, label: value }));
const UNSET_CHOICES = [
  { value: "", label: "None" },
  ...RuleSettingName.options.map((value) => ({ value, label: value })),
];
const parseSettingName = parsedBy(RuleSettingName, `one of ${RuleSettingName.options.join(", ")}`);

const classField = {
  kind: "select",
  name: "class",
  label: "Classification",
  choices: CLASSES,
  initial: "OS",
  hint: "decides which controls apply",
} as const;

const listFields = (releases: readonly IsmVersion[]) => [
  classField,
  releaseField("ism", "ISM release", releases),
];

/** The releases a change report may go to: only those after the engagement's own (#304). */
const diffFields = ({ releases, pinned }: FieldFacts) => [
  releaseField(
    "to",
    "Newer release",
    releases.filter((release) => pinned === undefined || compareIsmVersions(release, pinned) > 0),
    releases.length > 0 ? "No newer release in this version of aa" : undefined,
  ),
];

const listAction: TuiAction = {
  id: "controls-list",
  lane: "beside",
  title: "Controls: list those in scope for a classification",
  group: GROUP,
  slash: "controls",
  keywords: "aa controls list baseline ism",
  engagement: false,
  fields: listFields([]),
  fieldsFor: ({ releases }) => listFields(releases),
  async run(context, values) {
    const classification = Classification.parse(textOf(values, "class"));
    const pinned = parsedField(values, "ism", "ISM release", parseIsmVersion);
    if (!pinned.ok) return showError(context, "Controls", pinned.error);
    const result = listControls(context.deps, { classification, pinned: pinned.value });
    report(context, "Controls", result, renderControlsText);
  },
};

const diff: TuiAction = {
  id: "controls-diff",
  lane: "beside",
  title: "Controls: what changed since the pinned ISM release",
  group: GROUP,
  slash: "diff",
  keywords: "aa controls diff ism release changes",
  fields: diffFields({ releases: [] }),
  fieldsFor: diffFields,
  async run(context, values) {
    const to = parsedField(values, "to", "Newer release", parseIsmVersion);
    if (!to.ok) return showError(context, "Changes", to.error);
    report(
      context,
      "Changes",
      await reportChanges(opened(context), context.deps, to.value),
      renderPinnedDiffText,
    );
  },
};

export const scopeSet: TuiAction = {
  id: "scope-set",
  title: "Scope: mark a control in or out",
  group: GROUP,
  slash: "scope-set",
  keywords: "aa controls scope set in out",
  restField: "control",
  fields: [
    {
      kind: "text",
      name: "control",
      label: "Control",
      required: true,
      placeholder: "ISM-1507",
      hint: "its ISM id",
    },
    {
      kind: "select",
      name: "scope",
      label: "Scope",
      hint: "out of scope needs a reason",
      choices: [
        { value: "in", label: "In scope" },
        { value: "out", label: "Out of scope" },
      ],
      initial: "out",
    },
    {
      kind: "text",
      name: "reason",
      label: "Reason",
      required: true,
      hint: "as the CAF asks; kept encrypted",
    },
  ],
  async run(context, values) {
    const ismId = requiredField(values, "control", "Control", parseIsmId);
    if (!ismId.ok) return showError(context, "Scope", ismId.error);
    const reason = requiredField(values, "reason", "Reason", parseReason);
    if (!reason.ok) return showError(context, "Scope", reason.error);
    const change = {
      ismId: ismId.value,
      inScope: textOf(values, "scope") === "in",
      reason: reason.value,
    };
    report(
      context,
      "Scope",
      await markScope(opened(context), context.deps, change),
      renderScopeText,
    );
  },
};

export const scopeShow: TuiAction = {
  id: "scope-list",
  lane: "beside",
  title: "Scope: list the marks and reasons",
  group: GROUP,
  slash: "scope",
  keywords: "aa controls scope list",
  fields: [],
  async run(context) {
    report(context, "Scope", await scopeList(opened(context)), renderScopeText);
  },
};

export const rulesShow: TuiAction = {
  id: "rules-show",
  lane: "beside",
  title: "Rules: show the settings",
  group: GROUP,
  slash: "rules",
  keywords: "aa rules show settings",
  fields: [],
  async run(context) {
    report(
      context,
      "Rule settings",
      await setSettings(opened(context), {}, []),
      renderSettingsText,
    );
  },
};

/** `aa rules set`: the assessment date typed in, each other setting read from a JSON or TOML file. */
export const rulesSet: TuiAction = {
  id: "rules-set",
  title: "Rules: change the settings",
  group: GROUP,
  slash: "rules-set",
  keywords: "aa rules set settings assessment date files",
  fields: [
    { kind: "text", name: "assessmentDate", label: "Assessment date", hint: "FR-41, YYYY-MM-DD" },
    ...FILE_SETTINGS.map((name) => ({
      kind: "text" as const,
      name,
      label: `${name} file`,
      hint: FILE_HELP[name],
    })),
    {
      kind: "select",
      name: "unset",
      label: "Remove a setting",
      choices: UNSET_CHOICES,
      initial: "",
      hint: "goes back to having no value",
    },
  ],
  async run(context, values) {
    const date = parsedField(values, "assessmentDate", "Assessment date", parseDate);
    if (!date.ok) return showError(context, "Rule settings", date.error);
    const unset = parsedField(values, "unset", "Remove a setting", parseSettingName);
    if (!unset.ok) return showError(context, "Rule settings", unset.error);
    const given = Object.fromEntries(
      FILE_SETTINGS.map((name) => [name, textOf(values, name)]).filter(([, path]) => path !== ""),
    );
    context.work.stage("Reading and checking the settings files");
    const changes = await changesOf({
      ...given,
      ...(date.value !== undefined && { assessmentDate: date.value }),
    });
    if (!changes.ok) return showError(context, "Rule settings", changes.error);
    const result = await setSettings(
      opened(context),
      changes.value,
      unset.value === undefined ? [] : [unset.value],
    );
    report(context, "Rule settings", result, renderSettingsText);
  },
};

export const CONTROLS_ACTIONS: readonly TuiAction[] = [
  listAction,
  diff,
  scopeSet,
  scopeShow,
  rulesShow,
  rulesSet,
];
