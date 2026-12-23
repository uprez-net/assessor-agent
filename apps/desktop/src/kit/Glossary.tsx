import { GLOSSARY } from "@aa/ui/pure";
import { useState } from "react";
import { Input } from "#src/ui/input.tsx";

/**
 * The glossary (#258): every word the app uses, said once in plain English (`@aa/ui`'s GLOSSARY,
 * shared with the terminal app). Opened from info buttons at one term, and from Help in System.
 */
export function GlossaryList({ term }: { term?: string | undefined }) {
  const [query, setQuery] = useState("");
  const words = query.toLowerCase();
  const entries = GLOSSARY.filter((entry) =>
    `${entry.term} ${entry.means}`.toLowerCase().includes(words),
  );
  return (
    <>
      <label className="field-label" htmlFor="glossary-search">
        Search the glossary
      </label>
      <Input
        id="glossary-search"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <dl className="glossary">
        {entries.map((entry) => (
          <div
            key={entry.id}
            id={`glossary-${entry.id}`}
            className={entry.id === term ? "glossary-row is-current" : "glossary-row"}
          >
            <dt>{entry.term}</dt>
            <dd>{entry.means}</dd>
          </div>
        ))}
      </dl>
      {entries.length === 0 && <p className="empty-text">No word matches "{query}".</p>}
    </>
  );
}
