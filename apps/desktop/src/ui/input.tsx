import type { ComponentProps } from "react";
import { cn } from "#src/ui/cn.ts";

const CONTROL =
  "min-h-9 w-full min-w-0 rounded-md border border-input bg-background px-2.5 py-1 text-foreground placeholder:text-muted-foreground placeholder:opacity-100 disabled:opacity-50 aria-invalid:border-destructive";

/** shadcn/ui's input (decision 0013). */
export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(CONTROL, className)} {...props} />;
}

/** shadcn/ui's text area. */
export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cn(CONTROL, "resize-y", className)} {...props} />;
}

/**
 * shadcn/ui's native select. Its Radix select adds a `<style>` element while it runs, which the
 * app's content security policy blocks.
 */
export function NativeSelect({ className, ...props }: ComponentProps<"select">) {
  return <select className={cn(CONTROL, className)} {...props} />;
}

const TICK = "m-0 size-4 shrink-0 accent-link";

/** A native checkbox, so a form reads and submits it as any other field. */
export function Checkbox({ className, ...props }: Omit<ComponentProps<"input">, "type">) {
  return <input type="checkbox" className={cn(TICK, className)} {...props} />;
}

/** A native radio button; the arrow keys move within its `name`. */
export function Radio({ className, ...props }: Omit<ComponentProps<"input">, "type">) {
  return <input type="radio" className={cn(TICK, className)} {...props} />;
}
