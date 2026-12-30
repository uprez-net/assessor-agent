/**
 * What each action of the registry does, in one plain sentence (#258): shown beside its tab and
 * in its panel in the desktop app, and under its entry in the palette. One copy for every front
 * end, keyed by the action's id; a test fails when an action has no sentence here, or a sentence
 * names an action that no longer exists.
 */
export const ACTION_DESCRIPTIONS: Readonly<Record<string, string>> = {
  ask: "Ask a question in your own words and get an answer drawn from the evidence, with the quotes it rests on.",
  map: "Propose an outcome for each control from the evidence. You decide each one in Review.",
  gaps: "Run the rules over the evidence and draft requests for what is missing.",
  review: "Go through the proposals one control at a time and accept, edit or reject each.",
  ingest:
    "Add documents, folders or ZIP archives to the engagement, read and indexed on this computer.",
  import:
    "Read documents straight from a service such as GitHub, with a read-only key. You choose which ones first.",
  connections:
    "Disconnect a service, which removes its key, or keep an import that did not finish.",
  search: "Find passages in the evidence by meaning and by keywords.",
  "index-rebuild":
    "Embed every chunk again with the embeddings model in force, after that model changes.",
  models: "Change the provider and model for chat or for embeddings, and where the API key lives.",
  "model-list": "See which chat and embeddings models this engagement uses. Keys are never shown.",
  "model-test":
    "Send one tiny synthetic prompt, with no evidence, to check the chat model answers.",
  "model-defaults": "See the recommended model for each kind of computer, and why.",
  "model-forget-key": "Remove an API key from the OS keychain. The removal is audited.",
  "rfi-list": "See every request for information and which are due to be chased.",
  "rfi-add": "Raise one request for information, or every request drafted from the gaps.",
  "rfi-answer": "Record the client's answer to a request for information.",
  "rfi-close": "Close a request for information, with the day it closed.",
  "memory-add": "Keep a note, a house-style rule or an RFI answer for this engagement.",
  "memory-list": "See the notes, style rules and answers kept for this engagement.",
  "memory-search": "Find kept notes, style rules and answers by meaning or keywords.",
  "memory-edit": "Change the text or the controls of a kept item.",
  "memory-delete": "Delete a kept item for good. You are asked first, and the delete is audited.",
  "controls-list": "See the ISM controls that apply to a classification and release.",
  "controls-diff": "See what changed between the pinned ISM release and another release.",
  "scope-set": "Mark a control in or out of scope, with the reason, which is kept encrypted.",
  "scope-list": "See which controls are marked in or out of scope, and why.",
  "rules-show": "See the settings the gap rules use, such as review periods.",
  "rules-set": "Change the settings the gap rules use. Each change is audited.",
  export: "Write the controls matrix and the report drafts to a new folder.",
  seal: "Seal the engagement into a signed pack for hand-over and later checking.",
  "seal-verify": "Check a sealed pack offline, with the audit public key if you have it.",
  "audit-verify": "Check that the audit log is complete and has not been changed.",
  "audit-export": "Write the audit trail to a file, decrypted, for a reviewer.",
  settings: "Models, gap rules, scope and the name recorded with your decisions.",
  doctor: "Check that this computer can run Assessor Agent, and what to do about any failure.",
  support: "Prepare an issue report with no client data. Nothing is sent from the app.",
  update: "Check GitHub for a newer version, see what changed, and install it if you want to.",
  help: "See every key and command.",
  clear: "Clear the conversation. Nothing of it is kept.",
  lock: "Lock the engagement: its keys leave memory and the screens clear.",
  switch: "Lock this engagement and open another.",
  destroy: "Destroy this engagement and its keys for good. It cannot be undone.",
  quit: "Lock the engagement and quit.",
  setup: "Check the model server, choose models, set up the keychain and check this computer.",
};

/** An action's sentence, if it has one. */
export const actionDescription = (id: string): string | undefined => ACTION_DESCRIPTIONS[id];
