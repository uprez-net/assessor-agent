import { err, ok, type Result } from "@aa/core";
import type { FieldsData } from "@kenjiuno/msgreader";
import { chosenBody } from "#src/email/body.ts";
import { cfbChains } from "#src/email/cfb-chains.ts";
import { type AttachmentNote, formatMailbox, messageSegments } from "#src/email/message-text.ts";
import { MsgReader } from "#src/email/msg-reader.ts";
import { INLINE_IMAGE_MAX_BYTES, isTnefOrSmime } from "#src/email/parts.ts";
import { PARSE_ERRORS } from "#src/errors.ts";
import { mediaTypeForName } from "#src/media-types.ts";
import type { ContainerParser } from "#src/tree/context.ts";

const recipients = (data: FieldsData, type: "to" | "cc") =>
  (data.recipients ?? [])
    .filter((recipient) => recipient.recipType === type)
    .map((recipient) => formatMailbox(recipient.name, recipient.email))
    .join(", ");

/** The plain body, or the HTML body when the plain one is missing or a stub (`chosenBody`). */
const bodyText = (data: FieldsData): Promise<string> =>
  chosenBody(
    data.body,
    data.bodyHtml ?? (data.html ? new TextDecoder().decode(data.html) : undefined),
  );

/**
 * A header of the transport headers Outlook kept (`PidTagTransportMessageHeaders`), its folded
 * lines joined; undefined when the message kept none or lacks this one.
 */
function transportHeader(headers: string | undefined, name: string): string | undefined {
  if (headers === undefined) return undefined;
  const unfolded = headers.replace(/\r?\n[ \t]+/g, " ");
  const line = unfolded
    .split(/\r?\n/)
    .find((l) => l.toLowerCase().startsWith(`${name.toLowerCase()}:`));
  return line?.slice(name.length + 1).trim() || undefined;
}

type Reader = InstanceType<typeof MsgReader>;
/** As for `.eml` (#271): TNEF and S/MIME recorded unread, small hidden inline images skipped. */
function msgAttachmentFate(attachment: FieldsData, name: string): "read" | "unsupported" | "skip" {
  if (isTnefOrSmime(name, attachment.attachMimeTag)) return "unsupported";
  const inline =
    attachment.pidContentId !== undefined &&
    (attachment.attachmentHidden === true || (attachment.attachMimeTag ?? "").startsWith("image/"));
  return inline && (attachment.contentLength ?? 0) <= INLINE_IMAGE_MAX_BYTES ? "skip" : "read";
}

/**
 * The message, once its header fits the file, no two of its chains share a sector and no
 * directory entry has two parents (`cfbChains`): sharing, and a directory past its cap, is
 * refused as a bomb (a broken limit), before msgreader reads or rebuilds any stream.
 */
function readMessage(bytes: Uint8Array): Result<{ reader: Reader; data: FieldsData }> {
  const chains = cfbChains(bytes);
  if (chains !== "ok")
    return err(chains === "broken" ? PARSE_ERRORS.unreadable : PARSE_ERRORS.limit);
  try {
    const reader = new MsgReader(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    const data = reader.getFileData();
    return data.error === undefined ? ok({ reader, data }) : err(PARSE_ERRORS.unreadable);
  } catch {
    return err(PARSE_ERRORS.unreadable);
  }
}

function readAttachment(reader: Reader, attachment: FieldsData) {
  try {
    return reader.getAttachment(attachment);
  } catch {
    return undefined;
  }
}

/**
 * The Outlook `.msg` container (@kenjiuno/msgreader): sender, recipients, date, subject and
 * body as text, and each attachment, embedded messages included, as a file inside. Attachment
 * bytes count toward the tree's uncompressed total; one that cannot be read is recorded as
 * failed.
 */
export const parseMsg: ContainerParser = async (bytes, ctx) => {
  const message = readMessage(bytes);
  if (!message.ok) return message;
  const { reader, data } = message.value;
  const attachments = (data.attachments ?? []).map((attachment, i) => {
    const listed = attachment.fileName || `attachment-${i + 1}`;
    return { attachment, listed, fate: msgAttachmentFate(attachment, listed) };
  });
  const notes: AttachmentNote[] = [];
  for (const { attachment, listed, fate } of attachments) {
    if (fate === "skip") continue;
    if (fate === "unsupported") {
      notes.push({ name: listed, sizeBytes: attachment.contentLength ?? 0 });
      const recorded = ctx.recordUnread(listed, "unsupported");
      if (!recorded.ok) return recorded;
      continue;
    }
    const file = readAttachment(reader, attachment);
    const name = file?.fileName || listed;
    notes.push({ name, sizeBytes: file?.content.byteLength ?? 0 });
    if (file === undefined) {
      const recorded = ctx.recordUnread(name, "failed");
      if (!recorded.ok) return recorded;
      continue;
    }
    if (!ctx.budget.takeBytes(file.content.byteLength)) return err(PARSE_ERRORS.limit);
    const added = await ctx.addChild({
      name,
      bytes: file.content,
      declaredMediaType: mediaTypeForName(name),
    });
    if (!added.ok) return added;
  }
  const headers = data.headers;
  const segments = messageSegments({
    from: formatMailbox(data.senderName, data.senderSmtpAddress ?? data.senderEmail),
    replyTo: transportHeader(headers, "Reply-To"),
    to: recipients(data, "to"),
    cc: recipients(data, "cc"),
    date: data.messageDeliveryTime ?? data.clientSubmitTime,
    subject: data.subject,
    messageId: data.messageId ?? transportHeader(headers, "Message-ID"),
    inReplyTo: transportHeader(headers, "In-Reply-To"),
    references: transportHeader(headers, "References"),
    attachments: notes,
    body: await bodyText(data),
  });
  return ok(segments);
};
