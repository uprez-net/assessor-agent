/**
 * Where the text an email quotes or forwards starts (#271): the first line that opens an
 * attribution ("On … wrote:"), an Outlook reply block ("From: …" then "Sent:" or "Date:" within
 * three lines), an "Original Message" or forwarded-message rule, or a trailing run of `>` lines
 * (at least four in five of the lines left with text). Lines before it are the message's own.
 */
const OPENERS = [
  /^-{2,}\s*Original Message\s*-{2,}\s*$/i,
  /^-{2,}\s*Forwarded message\s*-{2,}\s*$/i,
  /^Begin forwarded message:\s*$/i,
  /^On\b.{0,300}\bwrote:\s*$/,
];
const OUTLOOK_FROM = /^\*?From:\*?\s+\S/;
const OUTLOOK_NEXT = /^\*?(?:Sent|Date):\*?\s+\S/;
const QUOTE_MARK = /^\s*>/;

/** True if the lines from `at` on are mostly quoted with `>`. */
function quotedTail(lines: readonly string[], at: number): boolean {
  const rest = lines.slice(at).filter((line) => line.trim() !== "");
  const marked = rest.filter((line) => QUOTE_MARK.test(line)).length;
  return rest.length > 0 && marked * 5 >= rest.length * 4;
}

/** An attribution split over two lines: "On Tue, 3 Nov 2026, Ann Lee" then "<ann@…> wrote:". */
const splitAttribution = (lines: readonly string[], at: number) =>
  /^On\b/.test(lines[at] ?? "") && /\bwrote:\s*$/.test(lines[at + 1] ?? "");

/** The index of the first quoted line, or `lines.length` when nothing is quoted. */
export function splitQuoted(lines: readonly string[]): number {
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at] as string;
    if (OPENERS.some((opener) => opener.test(line)) || splitAttribution(lines, at)) return at;
    const outlook =
      at > 0 &&
      OUTLOOK_FROM.test(line) &&
      lines.slice(at + 1, at + 4).some((next) => OUTLOOK_NEXT.test(next));
    if (outlook) return at;
    if (QUOTE_MARK.test(line) && quotedTail(lines, at)) return at;
  }
  return lines.length;
}
