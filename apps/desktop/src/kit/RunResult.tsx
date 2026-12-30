import { ErrorBanner, OutputBlock } from "#src/kit/Feedback.tsx";
import type { Ran } from "#src/state/controller.ts";

/**
 * What one action run showed: its refusals and failures by exit code, then the CLI's own text for
 * the result (as `aa` prints it). Screens with a table of their own draw the result data instead.
 */
export function RunResult({
  ran,
  onReport,
  textFolded = false,
}: {
  ran: Ran;
  onReport?: () => void;
  /** True when the screen drew the result data: the CLI's text is then one click away. */
  textFolded?: boolean;
}) {
  // An error's text repeats its banner, unless the reply has none: work that ended unexpectedly.
  const blocks = ran.output
    .filter((entry) => entry.tone !== "error" || ran.reply.errors.length === 0)
    .map((entry) => <OutputBlock key={entry.id} entry={entry} />);
  return (
    <div className="run-result">
      {ran.reply.errors.map((error) => (
        <ErrorBanner key={`${error.code}:${error.message}`} error={error} onReport={onReport} />
      ))}
      {textFolded && blocks.length > 0 ? (
        <details className="cli-text">
          <summary>Show the text, as aa prints it</summary>
          {blocks}
        </details>
      ) : (
        blocks
      )}
    </div>
  );
}
