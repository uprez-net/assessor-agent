import { map } from "@aa/core";
import { report, showError, type TuiAction } from "#src/tui/action.ts";
import { checkUpdates, confirmUpdate, fetchUpdate, offerOf } from "#src/update/flow.ts";
import { outcomeText, renderUpdateText } from "#src/update/render.ts";

const TITLE = "Updates";

/** `/update`: `aa update` inside the app; its installer runs once the engagement is locked. */
export const UPDATE_ACTION: TuiAction = {
  id: "update",
  title: "Check for updates: see what changed and install the new version",
  group: "App",
  slash: "update",
  keywords: "aa update upgrade new version release changelog",
  engagement: false,
  cancellable: true,
  fields: [],
  async run(context) {
    const { deps, work, dataRoot, app } = context;
    const { updates: host, prompter } = deps;
    work.stage("Asking GitHub for newer releases");
    const checked = await checkUpdates(host, work.signal);
    if (!report(context, TITLE, checked, renderUpdateText) || !checked.ok) return;
    const offer = offerOf(checked.value, host);
    if (!offer.ok) return showError(context, TITLE, offer.error);
    if (offer.value === null) return;
    const { version, bytes } = offer.value;
    work.stage("Waiting for your decision");
    const yes = await confirmUpdate(offer.value, checked.value.current, prompter);
    if (!yes.ok || !yes.value) return;
    work.stage(`Downloading version ${version} and checking its signature`);
    const ready = await fetchUpdate(offer.value, host, {
      dataRoot,
      signal: work.signal,
      onBytes: (received) => work.progress(Math.min(received, bytes), bytes),
    });
    if (!ready.ok) return showError(context, TITLE, ready.error);
    app.installUpdate(ready.value, (installed) => {
      const ended = map(installed, (outcome) => ({ ...checked.value, outcome }));
      report(context, TITLE, ended, ({ outcome }) => outcomeText(version, outcome));
    });
  },
};
