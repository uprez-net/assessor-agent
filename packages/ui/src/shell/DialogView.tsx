import { Box, Text, useInput, usePaste } from "ink";
import { type ReactNode, useState } from "react";
import { EditorLine } from "#src/shell/EditorLine.tsx";
import { EMPTY_EDITOR, editKey, editorOf, insert } from "#src/shell/editor.ts";
import { formKey, formPaste, formState, MAX_FIELD_CHARS } from "#src/shell/form.ts";
import { choiceText } from "#src/shell/fuzzy.ts";
import { appKeyOf } from "#src/shell/ink-keys.ts";
import { SelectView } from "#src/shell/SelectView.tsx";
import { type SelectState, selectKey, selectState } from "#src/shell/select.ts";
import { borderOf, styleOf } from "#src/shell/theme.tsx";
import type { Choice, Dialog, DialogAnswer, FieldSpec } from "#src/shell/types.ts";

/** The value of the extra "type your own" choice; never a real choice's value. */
const CUSTOM = "\u0000custom";

export interface DialogViewProps {
  readonly dialog: Dialog;
  readonly width: number;
  /** The most list rows a select dialog may draw. */
  readonly rows: number;
  readonly color: boolean;
  readonly onAnswer: (answer: DialogAnswer) => void;
  readonly onActivity?: () => void;
}

const CANCEL: DialogAnswer = { ok: false };

/** The props of the dialog of one kind. */
type Props<K extends Dialog["kind"]> = Omit<DialogViewProps, "dialog"> & {
  readonly dialog: Extract<Dialog, { kind: K }>;
};

/** The frame every dialog is drawn in: a rounded border, its title and the keys it takes. */
export function Panel(props: {
  readonly title: string;
  readonly color: boolean;
  readonly width: number;
  readonly keys: string;
  readonly tone?: "accent" | "warning" | undefined;
  readonly children: ReactNode;
}) {
  const tone = props.tone ?? "accent";
  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      {...borderOf(props.color, tone)}
      paddingX={1}
      width={props.width}
    >
      <Text {...styleOf(props.color, tone, { bold: true })} wrap="truncate-end">
        {props.title}
      </Text>
      {props.children}
      <Text {...styleOf(props.color, "muted")} wrap="truncate-end">
        {props.keys}
      </Text>
    </Box>
  );
}

const Message = ({ text, color }: { text: string | undefined; color: boolean }) =>
  text === undefined ? null : <Text {...styleOf(color, "plain")}>{text}</Text>;

function TextDialog({ dialog, width, color, onAnswer, onActivity }: Props<"text">) {
  const [editor, setEditor] = useState(() => editorOf(dialog.initial ?? ""));
  const [error, setError] = useState<string | undefined>();
  usePaste((text) => setEditor((e) => insert(e, text, MAX_FIELD_CHARS)));
  useInput((input, ink) => {
    onActivity?.();
    const key = appKeyOf(input, ink);
    if (key.escape) return onAnswer(CANCEL);
    if (key.enter) {
      const refused = dialog.validate?.(editor.text);
      if (refused === undefined) return onAnswer({ ok: true, value: editor.text });
      return setError(refused);
    }
    setError(undefined);
    setEditor((e) => editKey(e, key, MAX_FIELD_CHARS));
  });
  return (
    <Panel title={dialog.title} color={color} width={width} keys="Enter confirm · Esc cancel">
      <Message text={dialog.message} color={color} />
      <Box>
        <Text {...styleOf(color, "accent")}>{"› "}</Text>
        <EditorLine
          state={editor}
          width={width - 6}
          color={color}
          mask={dialog.mask}
          placeholder={dialog.placeholder}
        />
      </Box>
      {error !== undefined && <Text {...styleOf(color, "error")}>{error}</Text>}
    </Panel>
  );
}

function SelectDialog({ dialog, width, rows, color, onAnswer, onActivity }: Props<"select">) {
  const choices: Choice[] = [
    ...dialog.choices,
    ...(dialog.custom === undefined ? [] : [{ value: CUSTOM, label: dialog.custom }]),
  ];
  const height = Math.max(3, Math.min(rows, choices.length));
  const [list, setList] = useState<SelectState<Choice>>(() =>
    selectState(choices, height, (c) => c.value === dialog.initial),
  );
  const [typing, setTyping] = useState<typeof EMPTY_EDITOR | null>(null);
  usePaste((text) => {
    if (typing !== null) setTyping(insert(typing, text, MAX_FIELD_CHARS));
  });
  useInput((input, ink) => {
    onActivity?.();
    const key = appKeyOf(input, ink);
    if (typing !== null) {
      if (key.escape) return setTyping(null);
      if (key.enter && typing.text.trim() !== "")
        return onAnswer({ ok: true, value: typing.text.trim() });
      return setTyping(editKey(typing, key, MAX_FIELD_CHARS));
    }
    const step = selectKey(list, key, choiceText);
    if (step.kind === "cancel") return onAnswer(CANCEL);
    if (step.kind === "state") return setList(step.state);
    if (step.item.value === CUSTOM) return setTyping(editorOf(list.filter.text));
    onAnswer({ ok: true, value: step.item.value });
  });
  const keys =
    typing === null
      ? "↑↓ move · type to filter · Enter choose · Esc cancel"
      : "Enter confirm · Esc back to the list";
  return (
    <Panel title={dialog.title} color={color} width={width} keys={keys}>
      <Message text={dialog.message} color={color} />
      {typing === null ? (
        <SelectView
          state={list}
          rowOf={(c) => ({ label: c.label, hint: c.hint, badges: c.badges })}
          width={width - 4}
          color={color}
          filterPlaceholder="Type to filter"
        />
      ) : (
        <Box>
          <Text {...styleOf(color, "accent")}>{"› "}</Text>
          <EditorLine state={typing} width={width - 6} color={color} placeholder="Type a value" />
        </Box>
      )}
    </Panel>
  );
}

function ConfirmDialog({ dialog, width, color, onAnswer, onActivity }: Props<"confirm">) {
  const [yes, setYes] = useState(dialog.initial === true);
  useInput((input, ink) => {
    onActivity?.();
    const key = appKeyOf(input, ink);
    if (key.escape) return onAnswer(CANCEL);
    if (input === "y" || input === "Y") return onAnswer({ ok: true, value: true });
    if (input === "n" || input === "N") return onAnswer({ ok: true, value: false });
    if (key.enter) return onAnswer({ ok: true, value: yes });
    if (key.left || key.right || key.tab || input === " ") setYes((v) => !v);
  });
  const tone = dialog.danger === true ? "warning" : "accent";
  const option = (label: string, on: boolean) => (
    <Text {...styleOf(color, on ? tone : "muted", { bold: on })} inverse={color && on}>
      {color ? ` ${label} ` : on ? `[${label}]` : ` ${label} `}
    </Text>
  );
  return (
    <Panel title={dialog.title} color={color} width={width} tone={tone} keys="y / n · ←→ · Enter">
      <Text>{dialog.message}</Text>
      <Box gap={2}>
        {option("Yes", yes)}
        {option("No", !yes)}
      </Box>
    </Panel>
  );
}

/** How many of a switch's items are drawn at once. */
const ITEM_ROWS = 6;

/** The items a focused switch stands for, a window at a time, from `top`. */
function Items({ items, top, color }: { items: readonly string[]; top: number; color: boolean }) {
  const end = Math.min(items.length, top + ITEM_ROWS);
  return (
    <Box flexDirection="column" paddingLeft={4}>
      {items.slice(top, end).map((item) => (
        <Text key={item} wrap="truncate-middle">
          {item}
        </Text>
      ))}
      {items.length > ITEM_ROWS && (
        <Text {...styleOf(color, "muted")}>
          {`${top + 1} to ${end} of ${items.length} · PgUp/PgDn shows more`}
        </Text>
      )}
    </Box>
  );
}

const itemsOf = (field: FieldSpec | undefined): readonly string[] =>
  field?.kind === "toggle" ? (field.items ?? []) : [];

function FieldRow(props: {
  readonly field: FieldSpec;
  readonly focused: boolean;
  /** The first of a focused switch's items drawn. */
  readonly top: number;
  readonly value: string | boolean | undefined;
  readonly editor: typeof EMPTY_EDITOR | undefined;
  readonly width: number;
  readonly color: boolean;
}) {
  const { field, focused, color } = props;
  const labelWidth = Math.min(24, Math.floor(props.width / 3));
  const label = `${field.label}${field.kind === "text" && field.required === true ? " *" : ""}`;
  let control: ReactNode;
  if (field.kind === "text") {
    control = (
      <EditorLine
        state={props.editor ?? EMPTY_EDITOR}
        width={props.width - labelWidth - 3}
        color={color}
        focused={focused}
        placeholder={field.placeholder ?? ""}
      />
    );
  } else if (field.kind === "toggle") {
    control = <Text>{props.value === true ? "[x] yes" : "[ ] no"}</Text>;
  } else {
    const choice = field.choices.find((c) => c.value === props.value);
    control = <Text>{`‹ ${choice?.label ?? String(props.value ?? "")} ›`}</Text>;
  }
  return (
    <Box flexDirection="column">
      <Box>
        <Box width={labelWidth}>
          <Text {...styleOf(color, focused ? "accent" : "plain", { bold: focused })}>
            {`${focused ? "❯" : " "} ${label}`}
          </Text>
        </Box>
        {control}
      </Box>
      {focused && field.hint !== undefined && (
        <Text {...styleOf(color, "muted")} wrap="truncate-end">{`  ${field.hint}`}</Text>
      )}
      {focused && itemsOf(field).length > 0 && (
        <Items items={itemsOf(field)} top={props.top} color={color} />
      )}
    </Box>
  );
}

function FormDialog({ dialog, width, color, onAnswer, onActivity }: Props<"form">) {
  const [form, setForm] = useState(() => formState(dialog.fields));
  const [top, setTop] = useState(0);
  usePaste((text) => setForm((f) => formPaste(f, text)));
  useInput((input, ink) => {
    onActivity?.();
    if (ink.pageUp || ink.pageDown) {
      const last = Math.max(0, itemsOf(form.fields[form.focus]).length - ITEM_ROWS);
      return setTop((t) =>
        Math.min(last, Math.max(0, t + (ink.pageDown ? ITEM_ROWS : -ITEM_ROWS))),
      );
    }
    const step = formKey(form, appKeyOf(input, ink));
    if (step.kind === "cancel") return onAnswer(CANCEL);
    if (step.kind === "submit") return onAnswer({ ok: true, value: step.values });
    if (step.state.focus !== form.focus) setTop(0);
    setForm(step.state);
  });
  const keys = `Tab/↑↓ field · ←→ or Space change · Enter ${dialog.submitLabel ?? "run"} · Esc cancel`;
  return (
    <Panel title={dialog.title} color={color} width={width} keys={keys}>
      <Message text={dialog.message} color={color} />
      {form.fields.map((field, i) => (
        <FieldRow
          key={field.name}
          field={field}
          focused={i === form.focus}
          top={top}
          value={form.picks[field.name]}
          editor={form.texts[field.name]}
          width={width - 4}
          color={color}
        />
      ))}
      {form.error !== null && <Text {...styleOf(color, "error")}>{form.error}</Text>}
    </Panel>
  );
}

/** A dialog in place of the input box, keyed by its id so each starts with fresh state. */
export function DialogView(props: DialogViewProps) {
  switch (props.dialog.kind) {
    case "text":
      return <TextDialog key={props.dialog.id} {...props} dialog={props.dialog} />;
    case "select":
      return <SelectDialog key={props.dialog.id} {...props} dialog={props.dialog} />;
    case "confirm":
      return <ConfirmDialog key={props.dialog.id} {...props} dialog={props.dialog} />;
    case "form":
      return <FormDialog key={props.dialog.id} {...props} dialog={props.dialog} />;
  }
}
