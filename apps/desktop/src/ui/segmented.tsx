import { ToggleGroup } from "radix-ui";
import type { ReactNode } from "react";

export interface Segment<Id extends string> {
  readonly id: Id;
  readonly label: ReactNode;
  readonly disabled?: boolean;
}

/** One choice of a few, side by side (shadcn/ui's toggle group): the arrow keys move along it. */
export function Segmented<Id extends string>({
  label,
  value,
  items,
  onChange,
}: {
  label: string;
  value: Id;
  items: readonly Segment<Id>[];
  onChange: (id: Id) => void;
}) {
  return (
    <ToggleGroup.Root
      type="single"
      aria-label={label}
      value={value}
      onValueChange={(id) => id !== "" && onChange(id as Id)}
      className="switcher mb-5 flex w-fit flex-wrap gap-0.5 rounded-lg bg-secondary p-1"
    >
      {items.map((item) => (
        <ToggleGroup.Item
          key={item.id}
          value={item.id}
          disabled={item.disabled}
          className="inline-flex min-h-7.5 cursor-pointer items-center gap-1.5 rounded-md px-3 text-muted-foreground hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50 data-[state=on]:bg-background data-[state=on]:font-semibold data-[state=on]:text-foreground contrast-theme:data-[state=on]:underline"
        >
          {item.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
