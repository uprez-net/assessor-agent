import type { EvidenceLibraryItem } from "@aa/core";
import { DataTable } from "#src/kit/DataTable.tsx";
import { EmptyState } from "#src/kit/Feedback.tsx";
import { dayOf, sizeText } from "#src/kit/format.ts";
import { lookReason, typeWords } from "#src/screens/evidence/library.ts";

/**
 * The Evidence library (P14-T8): every stored file, with search, sort and the column chooser;
 * the items added since the screen was opened are marked "New". Opening a row shows its chunks.
 */
export function Library({
  items,
  added,
  onOpen,
}: {
  items: readonly EvidenceLibraryItem[];
  added: ReadonlySet<string>;
  onOpen: (item: EvidenceLibraryItem) => void;
}) {
  return (
    <DataTable<EvidenceLibraryItem>
      label="Evidence library"
      rows={items}
      rowKey={(item) => item.id}
      onOpen={onOpen}
      highlighted={(item) => added.has(item.id)}
      empty={
        <EmptyState title="No evidence yet" icon="evidence">
          Drop files, folders or ZIP archives above, or type their paths, then choose Add the
          evidence.
        </EmptyState>
      }
      columns={[
        { key: "name", label: "Name", value: (item) => item.name },
        {
          key: "type",
          label: "Type",
          value: (item) => typeWords(item.mediaType),
          render: (item) => <span title={item.mediaType}>{typeWords(item.mediaType)}</span>,
        },
        {
          key: "size",
          label: "Size",
          value: (item) => item.sizeBytes,
          render: (item) => sizeText(item.sizeBytes),
        },
        { key: "label", label: "Label", value: (item) => item.label },
        { key: "supplier", label: "Supplied by", value: (item) => item.suppliedBy ?? "" },
        { key: "ingested", label: "Ingested", value: (item) => dayOf(item.ingestedAt) },
        { key: "chunks", label: "Chunks", value: (item) => item.chunks },
        { key: "look", label: "Needs a look", value: (item) => lookReason(item) ?? "" },
      ]}
    />
  );
}
