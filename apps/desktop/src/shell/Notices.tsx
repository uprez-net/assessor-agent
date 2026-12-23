import { Toasts } from "#src/kit/Feedback.tsx";
import { useApp, useAppState } from "#src/shell/context.ts";

/** The notices above the status strip. It alone follows the log, so a notice redraws no screen. */
export function Notices() {
  const app = useApp();
  const log = useAppState((state) => state.log);
  return <Toasts entries={log} onDismiss={(id) => app.dismiss(id)} />;
}
