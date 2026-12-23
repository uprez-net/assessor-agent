import { Popover as Primitive } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "#src/ui/cn.ts";

/**
 * shadcn/ui's popover (decision 0013): Esc or a click elsewhere closes it and focus returns to
 * its button. It is not modal, since Radix's scroll lock adds a `<style>` element that the app's
 * content security policy blocks, and it opens in place, so it also works inside a `<dialog>`.
 */
export function Popover({
  trigger,
  label,
  className,
  children,
  ...props
}: { trigger: ReactNode; label: string } & ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Root>
      <Primitive.Trigger asChild>{trigger}</Primitive.Trigger>
      <Primitive.Content
        align="end"
        sideOffset={6}
        collisionPadding={8}
        aria-label={label}
        className={cn(
          "z-20 rounded-lg border border-border bg-popover p-4 text-popover-foreground shadow-lg data-[state=open]:animate-in data-[state=open]:fade-in-0 motion-reduce:animate-none",
          className,
        )}
        {...props}
      >
        {children}
      </Primitive.Content>
    </Primitive.Root>
  );
}
