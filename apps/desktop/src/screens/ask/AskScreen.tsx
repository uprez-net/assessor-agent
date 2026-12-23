import { useState } from "react";
import { ActionPanel } from "#src/screens/ActionPanel.tsx";
import { Conversation } from "#src/screens/ask/Conversation.tsx";
import { SearchHits } from "#src/screens/ask/SearchHits.tsx";

type Tab = "ask" | "search";

/** Ask and search (P14-T9): the conversation, and hybrid search of the evidence. */
export function AskScreen() {
  const [tab, setTab] = useState<Tab>("ask");
  return (
    <>
      <fieldset className="switcher">
        <legend className="visually-hidden">Ask or search</legend>
        {(["ask", "search"] as const).map((id) => (
          <button
            key={id}
            type="button"
            className="switcher-item"
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
          >
            {id === "ask" ? "Ask" : "Search"}
          </button>
        ))}
      </fieldset>
      {tab === "ask" ? (
        <Conversation />
      ) : (
        <div className="fill-scroll">
          <div className="fill-column">
            <ActionPanel
              actionId="search"
              submitLabel="Search"
              intro={
                "Put a phrase in double quotes to match it exactly. Keyword only searches without the embeddings model."
              }
              renderData={(data) => <SearchHits data={data} />}
            />
          </div>
        </div>
      )}
    </>
  );
}
