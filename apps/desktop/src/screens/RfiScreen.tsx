import { ActionScreen } from "#src/screens/ActionScreen.tsx";

/**
 * Requests for information (P14-T12): the log and the chase list for a day, raising one or every
 * request drafted from the gaps, recording an answer and closing one. Each runs `aa rfi`'s own
 * code, audited as the CLI audits it; dates are checked as YYYY-MM-DD before they are sent.
 */
export function RfiScreen() {
  return (
    <ActionScreen
      label="Requests for information"
      choices={[
        {
          id: "rfi-list",
          label: "Log",
          icon: "rfi",
          autoRun: true,
          intro:
            "Every request, RFI-001 on, with the chase list for a day. Give a file to save the log.",
        },
        {
          id: "rfi-add",
          label: "Raise",
          icon: "add",
          intro: "Raise one request, or every request drafted from the gaps.",
        },
        {
          id: "rfi-answer",
          label: "Answer",
          icon: "edit",
          intro: "Record the client's answer to a request.",
        },
        {
          id: "rfi-close",
          label: "Close",
          icon: "accept",
          intro: "Close a request, with its answer if none is recorded yet, and the day it closed.",
        },
      ]}
    />
  );
}

/**
 * Engagement memory (P14-T12): notes, house-style rules and RFI answers the assessor keeps, to
 * add, list, search, edit and delete (with a confirm; audited), as `aa memory` does.
 */
export function MemoryScreen() {
  return (
    <ActionScreen
      label="Memory"
      choices={[
        {
          id: "memory-list",
          label: "Items",
          icon: "memory",
          autoRun: true,
          intro: "Every item, filtered by kind and control if you choose.",
        },
        {
          id: "memory-add",
          label: "Add",
          icon: "add",
          intro: "A note, a house-style rule or an RFI answer, tied to controls if you give them.",
        },
        {
          id: "memory-search",
          label: "Search",
          icon: "search",
          intro: "Search the items, by meaning and keywords, or keywords only.",
        },
        {
          id: "memory-edit",
          label: "Edit",
          icon: "edit",
          intro: "Change an item's text or controls.",
        },
        {
          id: "memory-delete",
          label: "Delete",
          icon: "reject",
          intro: "Delete an item for good. You are asked first; the delete is audited.",
        },
      ]}
    />
  );
}
