import { cva } from "class-variance-authority";
import type { ReactNode } from "react";
import { Icon, type IconName } from "#src/kit/icons.tsx";

/** shadcn/ui's badge, with a tone per status (decision 0013). */
const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border border-transparent px-2 py-px text-[0.86rem] font-medium whitespace-nowrap contrast-theme:border-current",
  {
    variants: {
      tone: {
        neutral: "bg-secondary",
        primary: "bg-secondary",
        ok: "bg-ok-soft text-ok",
        warning: "bg-warning-soft text-warning",
        danger: "bg-danger-soft text-destructive",
        info: "bg-info-soft text-link",
      },
    },
  },
);

/** A badge's tint: one of the soft tokens (#259). The words inside always say what it means. */
export type BadgeTone = "neutral" | "primary" | "ok" | "warning" | "danger" | "info";

/** A filled, rounded badge with an icon beside its words. */
export function Badge({
  tone = "neutral",
  icon,
  children,
}: {
  tone?: BadgeTone;
  icon?: IconName;
  children: ReactNode;
}) {
  return (
    <span data-tone={tone} className={badgeVariants({ tone })}>
      {icon !== undefined && <Icon name={icon} />}
      {children}
    </span>
  );
}

interface Look {
  readonly tone: BadgeTone;
  readonly icon: IconName;
}

/** How a review status looks, by the words `statusLabel` gives it. */
const STATUS_LOOKS: Readonly<Record<string, Look>> = {
  "new suggestion": { tone: "info", icon: "info" },
  accepted: { tone: "ok", icon: "accept" },
  edited: { tone: "primary", icon: "edit" },
  rejected: { tone: "danger", icon: "reject" },
  "needs assessor": { tone: "warning", icon: "warning" },
  proposed: { tone: "neutral", icon: "review" },
};

/** How an outcome looks, by its name in the assessment framework's list. */
const OUTCOME_LOOKS: Readonly<Record<string, Look>> = {
  Effective: { tone: "ok", icon: "success" },
  Ineffective: { tone: "danger", icon: "error" },
  "Not implemented": { tone: "danger", icon: "error" },
  "Alternate control": { tone: "info", icon: "switch" },
  "Not assessed": { tone: "warning", icon: "warning" },
  "No visibility": { tone: "warning", icon: "warning" },
  "Not applicable": { tone: "neutral", icon: "close" },
};

const PLAIN: Look = { tone: "neutral", icon: "info" };

export const statusLook = (status: string): Look => STATUS_LOOKS[status] ?? PLAIN;
export const outcomeLook = (outcome: string): Look => OUTCOME_LOOKS[outcome] ?? PLAIN;
