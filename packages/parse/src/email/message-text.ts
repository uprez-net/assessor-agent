import { MAX_SEGMENT_LABEL_CHARS, type ParsedSegment } from "@aa/core";
import { splitQuoted } from "#src/email/quoted.ts";
import { splitLines } from "#src/lines.ts";
import { blockSegments } from "#src/text/blocks.ts";

/** A file attached to an email: its name and size, listed in the header (#271). */
export interface AttachmentNote {
  readonly name: string;
  readonly sizeBytes: number;
}

/** The parts of an email that become its text; every header is optional. */
export interface MessageText {
  readonly from?: string | undefined;
  readonly sender?: string | undefined;
  readonly replyTo?: string | undefined;
  readonly to?: string | undefined;
  readonly cc?: string | undefined;
  /** The Date header as the message gives it; shown normalised to ISO 8601, the original kept. */
  readonly date?: string | undefined;
  readonly subject?: string | undefined;
  readonly messageId?: string | undefined;
  readonly inReplyTo?: string | undefined;
  readonly references?: string | undefined;
  readonly attachments?: readonly AttachmentNote[] | undefined;
  readonly body: string;
}

/** One mailbox as `Name <address>`, or whichever of the two is there. */
export function formatMailbox(name: string | undefined, address: string | undefined): string {
  if (name && address) return `${name} <${address}>`;
  return name || address || "";
}

/** A header value on one line: folded values joined, ends trimmed. */
const oneLine = (value: string | undefined) => value?.replace(/\s*[\r\n]+\s*/g, " ").trim() ?? "";

/** `raw` as ISO 8601 in UTC, or undefined when it is no date. */
export function isoDate(raw: string | undefined): string | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  const time = Date.parse(raw);
  return Number.isNaN(time) ? undefined : new Date(time).toISOString().replace(".000Z", "Z");
}

/** The Date line: ISO 8601, then the original when it says it differently. */
function dateLine(raw: string | undefined): string {
  const original = oneLine(raw);
  const iso = isoDate(original);
  if (iso === undefined) return original;
  return iso === original ? iso : `${iso} (sent as: ${original})`;
}

const MESSAGE_ID = /<[^<>\s]+>/g;

/**
 * The thread a message belongs to: the first message of its References, else the one it replies
 * to, else itself. Every message of one thread names the same root, so they group without a hash.
 */
export function threadOf(message: MessageText): string | undefined {
  const [root] = [message.references, message.inReplyTo, message.messageId].flatMap(
    (value) => oneLine(value).match(MESSAGE_ID)?.slice(0, 1) ?? [],
  );
  return root;
}

const sizeText = (bytes: number) =>
  bytes < 1000 ? `${bytes} B` : `${Math.round(bytes / 100) / 10} kB`;

/** The header lines people cite, in the order mail clients show them. */
function headerLines(message: MessageText): string[] {
  const attachments = (message.attachments ?? [])
    .map(({ name, sizeBytes }) => `${name} (${sizeText(sizeBytes)})`)
    .join(", ");
  const lines: [string, string][] = [
    ["From", oneLine(message.from)],
    ["Sender", oneLine(message.sender)],
    ["Reply-To", oneLine(message.replyTo)],
    ["To", oneLine(message.to)],
    ["Cc", oneLine(message.cc)],
    ["Date", dateLine(message.date)],
    ["Subject", oneLine(message.subject)],
    ["Message-ID", oneLine(message.messageId)],
    ["In-Reply-To", oneLine(message.inReplyTo)],
    ["References", oneLine(message.references)],
    ["Thread", threadOf(message) ?? ""],
    ["Attachments", attachments],
  ];
  return lines.flatMap(([label, value]) => (value === "" ? [] : [`${label}: ${value}`]));
}

/** `text` cut to `max` characters, with an ellipsis when cut. */
const clipped = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1)}…`;

/** The context every chunk of the message starts from (#272): subject, sender, date, thread. */
export function messageLabel(message: MessageText): string | undefined {
  const subject = oneLine(message.subject);
  const parts = [
    subject === "" ? "Email" : `Email "${clipped(subject, 120)}"`,
    oneLine(message.from) && `from ${clipped(oneLine(message.from), 80)}`,
    isoDate(message.date) && `on ${isoDate(message.date)}`,
    threadOf(message) && `thread ${threadOf(message)}`,
  ].filter((part): part is string => Boolean(part));
  return clipped(parts.join(" "), MAX_SEGMENT_LABEL_CHARS);
}

/**
 * An email as segments: its header lines as one segment, a blank line, then the body a paragraph
 * at a time. Text it quotes or forwards from earlier messages is one segment of its own, marked
 * `quoted`, after the body (#271). Line positions count from the first header line. The first
 * segment carries the message's label.
 */
export function messageSegments(message: MessageText): ParsedSegment[] {
  const header = headerLines(message);
  const firstBodyLine = header.length === 0 ? 1 : header.length + 2;
  const lines = splitLines(message.body);
  const quotedAt = splitQuoted(lines);
  const segments: ParsedSegment[] = [
    ...(header.length === 0
      ? []
      : [{ text: header.join("\n"), lineStart: 1, lineEnd: header.length }]),
    ...blockSegments(lines.slice(0, quotedAt), {}, firstBodyLine),
  ];
  const quoted = lines.slice(quotedAt);
  const first = quoted.findIndex((line) => line.trim() !== "");
  const last = quoted.findLastIndex((line) => line.trim() !== "");
  if (first >= 0) {
    const lineStart = firstBodyLine + quotedAt + first;
    const text = quoted.slice(first, last + 1).join("\n");
    segments.push({ text, lineStart, lineEnd: lineStart + last - first, quoted: true });
  }
  const label = messageLabel(message);
  const [head, ...rest] = segments;
  return head === undefined || label === undefined ? segments : [{ ...head, label }, ...rest];
}
