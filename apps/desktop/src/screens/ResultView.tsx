import { DataTable } from "#src/kit/DataTable.tsx";
import { cellText, columnsOf, factsOf, labelOf, type Row, rowsOf } from "#src/screens/result.ts";

/** The most columns shown at first; the rest wait in the column chooser. */
const SHOWN_COLUMNS = 6;

/** A command's `--json` result as facts and a table (see result.ts). */
export function ResultView({ data, label }: { data: unknown; label: string }) {
  const facts = factsOf(data);
  const rows = rowsOf(data);
  if (facts.length === 0 && rows === null) return null;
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
      {rows !== null && (
        <DataTable<Row>
          label={label}
          rows={rows}
          rowKey={(row) => String(rows.indexOf(row))}
          columns={columnsOf(rows).map((key, index) => ({
            key,
            label: labelOf(key),
            value: (row) => {
              const value = row[key];
              return typeof value === "number" || typeof value === "boolean"
                ? value
                : cellText(value);
            },
            hidden: index >= SHOWN_COLUMNS,
          }))}
        />
      )}
    </div>
  );
}
