import { htmlToText } from "#src/email/html-text.ts";

/**
 * A plain part that only points at the HTML one: "view this email in your browser", "having
 * trouble viewing", "your email client does not support HTML".
 */
const STUB =
  /view (?:this|it|the) (?:e-?mail|message|newsletter )?(?:online|in (?:your|a|the) (?:web )?browser)|having trouble (?:viewing|reading)|(?:client|program) (?:does not|doesn't|cannot|can't) (?:support|display|show) html|html (?:version|e-?mail) of this/i;
/** A stub is short; a long plain part that mentions a browser is still the message. */
const STUB_MAX_CHARS = 600;

/**
 * The body to read (#271): the plain part, unless it is missing, a stub that points at the HTML
 * part, or under half as long as the HTML part's text, in which case the HTML part converted by
 * string rules (`htmlToText`: never rendered, fetched or run). An HTML part with no readable text
 * never replaces a plain part, stub or not.
 */
export async function chosenBody(
  text: string | undefined,
  html: string | undefined,
): Promise<string> {
  const plain = text?.trim() ?? "";
  if (html === undefined || html.trim() === "") return text ?? "";
  const fromHtml = await htmlToText(html);
  if (plain === "") return fromHtml;
  if (fromHtml.trim() === "") return text ?? "";
  const stub = plain.length <= STUB_MAX_CHARS && STUB.test(plain);
  return stub || plain.length * 2 < fromHtml.trim().length ? fromHtml : (text ?? "");
}
