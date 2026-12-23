import { useState } from "react";
import { ActionPanel } from "#src/screens/ActionPanel.tsx";
import { Conversation } from "#src/screens/ask/Conversation.tsx";
import { SearchHits } from "#src/screens/ask/SearchHits.tsx";
import { Segmented } from "#src/ui/segmented.tsx";

type Tab = "ask" | "search";

/** Ask and search (P14-T9): the conversation, and hybrid search of the evidence. */
export function AskScreen() {
  const [tab, setTab] = useState<Tab>("ask");
  return (
    <>
      <Segmented<Tab>
        label="Ask or search"
        value={tab}
        onChange={setTab}
        items={[
          { id: "ask", label: "Ask" },
          { id: "search", label: "Search" },
        ]}
      />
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
