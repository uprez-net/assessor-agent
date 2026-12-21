import { ErrorBanner, OutputBlock } from "#src/kit/Feedback.tsx";
import type { Ran } from "#src/state/controller.ts";

/**
 * What one action run showed: its refusals and failures by exit code, then the CLI's own text for
 * the result (as `aa` prints it). Screens with a table of their own draw the result data instead.
 */
export function RunResult({ ran, onReport }: { ran: Ran; onReport?: () => void }) {
  return (
    <div className="run-result">
      {ran.reply.errors.map((error) => (
        <ErrorBanner key={`${error.code}:${error.message}`} error={error} onReport={onReport} />
      ))}
      {ran.output
        .filter((entry) => entry.tone !== "error")
        .map((entry) => (
          <OutputBlock key={entry.id} entry={entry} />
        ))}
    </div>
  );
}
