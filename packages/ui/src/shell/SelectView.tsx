import { Box, Text } from "ink";
import { EditorLine } from "#src/shell/EditorLine.tsx";
import type { SelectState } from "#src/shell/select.ts";
import { selectedStyle, styleOf } from "#src/shell/theme.tsx";

/** What a list row shows: a label, its badges in brackets and, dimmer beside it, a hint. */
export interface Row {
  readonly label: string;
  readonly hint?: string | undefined;
  readonly badges?: readonly string[] | undefined;
}

export interface SelectViewProps<T> {
  readonly state: SelectState<T>;
  readonly rowOf: (item: T) => Row;
  readonly width: number;
  readonly color: boolean;
  /** The filter's grey text; the filter line is drawn only with one. */
  readonly filterPlaceholder?: string | undefined;
  readonly empty?: string | undefined;
}

/**
 * A filterable list (the palette, a dropdown): the filter line, then only the rows in view, the
 * cursor's row inverted (or marked `>` without colour), and how many more lie above and below.
 */
export function SelectView<T>({
  state,
  rowOf,
  width,
  color,
  filterPlaceholder,
  empty,
}: SelectViewProps<T>) {
  const end = Math.min(state.visible.length, state.top + state.height);
  const rows = state.visible.slice(state.top, end);
  const below = state.visible.length - end;
  return (
    <Box flexDirection="column">
      {filterPlaceholder !== undefined && (
        <Box>
          <Text {...styleOf(color, "accent", { bold: true })}>{"⌕ "}</Text>
          <EditorLine
            state={state.filter}
            width={width - 2}
            color={color}
            placeholder={filterPlaceholder}
          />
        </Box>
      )}
      {state.top > 0 && <Text {...styleOf(color, "muted")}>{`  ↑ ${state.top} more`}</Text>}
      {rows.length === 0 && (
        <Text {...styleOf(color, "muted")}>{`  ${empty ?? "Nothing matches"}`}</Text>
      )}
      {rows.map((item, i) => {
        const on = state.top + i === state.cursor;
        const row = rowOf(item);
        const marker = on ? (color ? "❯ " : "> ") : "  ";
        return (
          <Text key={`${state.top + i}:${row.label}`} wrap="truncate-end">
            <Text {...styleOf(color, on ? "accent" : undefined, { bold: on })}>{marker}</Text>
            <Text {...selectedStyle(color, on)}>{row.label}</Text>
            {row.badges?.map((badge) => (
              <Text key={badge} {...styleOf(color, "info")}>{` [${badge}]`}</Text>
            ))}
            {row.hint !== undefined && <Text {...styleOf(color, "muted")}>{`  ${row.hint}`}</Text>}
          </Text>
        );
      })}
      {below > 0 && <Text {...styleOf(color, "muted")}>{`  ↓ ${below} more`}</Text>}
    </Box>
  );
}
