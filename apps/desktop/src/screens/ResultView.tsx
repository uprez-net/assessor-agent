import { DataTable } from "#src/kit/DataTable.tsx";
import { cellText, columnsOf, factsOf, labelOf, listsOf, type Row } from "#src/screens/result.ts";

/** The most columns shown at first; the rest wait in the column chooser. */
const SHOWN_COLUMNS = 6;

function Table({ rows, label }: { rows: Row[]; label: string }) {
  return (
    <DataTable<Row>
      label={label}
      rows={rows}
      rowKey={(row) => String(rows.indexOf(row))}
      columns={columnsOf(rows).map((key, index) => ({
        key,
        label: labelOf(key),
        value: (row) => {
          const value = row[key];
          return typeof value === "number" || typeof value === "boolean" ? value : cellText(value);
        },
        hidden: index >= SHOWN_COLUMNS,
      }))}
    />
  );
}

/** A command's `--json` result as facts and a table per list of records (see result.ts). */
export function ResultView({ data, label }: { data: unknown; label: string }) {
  const facts = factsOf(data);
  const lists = listsOf(data);
  if (facts.length === 0 && lists.length === 0) return null;
  return (
    <div className="result-view">
      {facts.length > 0 && (
        <dl className="facts">
          {facts.map(([name, value]) => (
            <div key={name} className="fact">
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {lists.map(([key, rows]) => (
        <section key={key} className="result-list" aria-label={key === "" ? label : labelOf(key)}>
          {lists.length > 1 && <h3 className="panel-title">{labelOf(key)}</h3>}
          <Table rows={rows} label={key === "" ? label : `${label}: ${labelOf(key)}`} />
        </section>
      ))}
    </div>
  );
}
