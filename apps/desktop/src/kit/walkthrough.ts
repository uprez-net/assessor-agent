import type { Screen } from "#src/state/controller.ts";

/** One step of an assessment: what to do, what shows that it worked, and what to do if not. */
export interface WalkthroughStep {
  readonly title: string;
  readonly screen: Screen;
  readonly act: string;
  readonly see: string;
  readonly ifNot: string;
}

/**
 * An assessment from start to finish (#304), read offline under System, Help. The walkthrough at
 * the top of `docs/desktop.md` has the same steps, by the same titles, in full.
 */
export const WALKTHROUGH: readonly WalkthroughStep[] = [
  {
    title: "Set up this computer",
    screen: "setup",
    act: "Choose Start setup and answer each page: the model server, its address, the chat model and the embeddings model.",
    see: "A summary of what is ready, each check marked Passed.",
    ifNot:
      "The page says what to do next. A model server that does not answer is usually not started, or at another address. Choose Check again once it is.",
  },
  {
    title: "Create an engagement",
    screen: "home",
    act: "Choose New engagement. Give its name, classification, ISM release, chat provider and a passphrase, then store the recovery code it shows you, offline.",
    see: "The engagement's name and classification at the top of the window.",
    ifNot:
      "Each field that needs a change says so. Hosted providers are offered only for non-classified (NC) systems.",
  },
  {
    title: "Add the evidence",
    screen: "evidence",
    act: "Drop the client's files, folders or ZIP archives on the page, then choose Add the evidence. Originals are only read.",
    see: "Added, with the number of paths, and every file in the evidence library.",
    ifNot:
      "The Needs a look column says why a file gave no text. Ask the client for a readable copy, or add it as another format.",
  },
  {
    title: "Map the controls and find the gaps",
    screen: "analysis",
    act: "Run Map, for a few controls first or for all in scope. When it ends, run Gaps. You can go on working while they run, but only one of them runs at a time.",
    see: "A proposed outcome for each control with the quotes it rests on, then the gaps and the requests drafted from them.",
    ifNot:
      "If the model does not answer, test it under Models. Gaps can also run on rules only, with no model.",
  },
  {
    title: "Ask about the evidence",
    screen: "ask",
    act: "Ask a question in your own words. Give an assessment cutoff if the answer depends on a date.",
    see: "An answer in parts, each with the exact passage it quotes and where that is.",
    ifNot:
      "What the evidence does not show is said, never guessed. Use Search for an exact word or number, or add the missing document.",
  },
  {
    title: "Review every proposal",
    screen: "review",
    act: "Open the review queue. Read the evidence for each control, then accept, edit or reject. An edit or a reject needs your justification.",
    see: "Each control marked with your decision. Nothing is an outcome until you decide it.",
    ifNot:
      "A control with nothing to accept has no proposed outcome: choose Edit to set one yourself. If a newer proposal was made since, close the review and open it again.",
  },
  {
    title: "Send requests to the client",
    screen: "rfis",
    act: "Under Raise, write a request, or turn on From the gaps to raise every drafted one. Send them to the client yourself, then record each answer and close it.",
    see: "Each request in the log with its number, RFI-001 on, and what is still open.",
    ifNot:
      "If there is nothing to raise from the gaps, run Gaps first. When new documents arrive, add them as evidence and map those controls again.",
  },
  {
    title: "Export the report",
    screen: "outputs",
    act: "Under Export, name a new folder. The files in it are in clear: keep them as the classification requires.",
    see: "The controls matrix (XLSX) and the report drafts (DOCX and Markdown) in that folder.",
    ifNot:
      "Every control in scope must be decided first. To export a draft before that, turn on Export the decided controls though some are undecided.",
  },
  {
    title: "Seal, check and lock",
    screen: "outputs",
    act: "Under Seal, name a new folder for the pack, then give that folder to Check a pack. The pack is signed but not encrypted: keep it as the classification requires. Lock the engagement when you leave it.",
    see: "The pack reported as intact, and Home saying No engagement open.",
    ifNot:
      "Consistent means the pack matches, but this computer has no trusted key to say who signed it: compare the key's fingerprint with the one Seal showed. If it says tampered, do not hand it over: seal again to a new folder.",
  },
];
