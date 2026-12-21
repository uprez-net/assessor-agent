import type { ReactNode } from "react";
import { Icon, type IconName } from "#src/kit/icons.tsx";

/**
 * A rounded card (#259): a heading with its icon, a line that says what it is for, its content,
 * and its actions at the foot. Used for the Models screen's roles, setup's provider choices and
 * the Home screen's first steps.
 */
export function Card({
  title,
  icon,
  description,
  children,
  actions,
  tone,
  label,
}: {
  title: string;
  icon?: IconName;
  description?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  /** A tint for the card: one of the soft tokens. The words still say what it means. */
  tone?: "primary" | "ok" | "warning" | "danger" | "info";
  /** The region's name, when the title alone is not enough. */
  label?: string;
}) {
  return (
    <section
      className={tone === undefined ? "card" : `card card-${tone}`}
      aria-label={label ?? title}
    >
      <h3 className="card-title">
        {icon !== undefined && <Icon name={icon} />}
        {title}
      </h3>
      {description !== undefined && <p className="card-text">{description}</p>}
      {children}
      {actions !== undefined && <div className="card-actions">{actions}</div>}
    </section>
  );
}
