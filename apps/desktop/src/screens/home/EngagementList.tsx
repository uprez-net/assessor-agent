import type { GuiEngagementEntry } from "@aa/core";
import type { ReactNode } from "react";
import { DataTable } from "#src/kit/DataTable.tsx";
import { EmptyState } from "#src/kit/Feedback.tsx";
import { dayOf } from "#src/kit/format.ts";

export interface EngagementListProps {
  readonly items: readonly GuiEngagementEntry[];
  readonly openId: string | null;
  readonly onOpen: (entry: GuiEngagementEntry) => void;
  readonly onNew: () => void;
  /** What can be done with the chosen engagement, in one row under the list (#287). */
  readonly rowActions?: (entry: GuiEngagementEntry) => ReactNode;
}

/**
 * The engagements in the data folder, newest first (P14-T6), from their plaintext manifests:
 * classification, ISM release and the day made. Names are encrypted, so each shows by its id.
 */
export function EngagementList({ items, openId, onOpen, onNew, rowActions }: EngagementListProps) {
  if (items.length === 0)
    return (
      <EmptyState
        title="No engagements yet"
        action={
          <button type="button" className="button" onClick={onNew}>
            Create your first engagement
          </button>
        }
      >
        An engagement holds one assessment: its evidence, findings and audit log, encrypted.
      </EmptyState>
    );
  return (
    <DataTable<GuiEngagementEntry>
      label="Engagements"
      rows={items}
      rowKey={(entry) => entry.id}
      onOpen={onOpen}
      rowActions={rowActions}
      height={Math.min(420, 34 * (items.length + 1) + 8)}
      columns={[
        {
          key: "id",
          label: "Engagement",
          value: (entry) => entry.id,
          render: (entry) => (
            <>
              <code>{entry.id.slice(0, 8)}</code>
              {entry.id === openId && <span className="tone-label"> (open)</span>}
              {!entry.readable && (
                <span className="tone-warning"> (cannot be read: finish its destroy)</span>
              )}
            </>
          ),
        },
        { key: "class", label: "Classification", value: (entry) => entry.classification ?? "" },
        { key: "ism", label: "ISM release", value: (entry) => entry.ismVersion ?? "" },
        { key: "created", label: "Created", value: (entry) => dayOf(entry.createdAt) },
      ]}
    />
  );
}
