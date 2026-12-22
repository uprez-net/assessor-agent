import { err, ok } from "@aa/core";
import PostalMime, { type Address, type Attachment, type Email } from "postal-mime";
import { chosenBody } from "#src/email/body.ts";
import { formatMailbox, messageSegments } from "#src/email/message-text.ts";
import { INLINE_IMAGE_MAX_BYTES, isTnefOrSmime } from "#src/email/parts.ts";
import { PARSE_ERRORS } from "#src/errors.ts";
import { claimedMediaType } from "#src/media-types.ts";
import type { ContainerParser } from "#src/tree/context.ts";

/** postal-mime's own caps, thrown with these codes, are limits like ours. */
const LIMIT_CODES = new Set([
  "EMAXNESTINGDEPTH",
  "EMAXHEADERSIZE",
  "EMAXPARTCOUNT",
  "EMAXFORWARDEDADDRESSES",
]);

const isLimitError = (cause: unknown) =>
  typeof cause === "object" &&
  cause !== null &&
  LIMIT_CODES.has(String((cause as { code?: unknown }).code));

const formatAddress = (address: Address): string =>
  address.group === undefined
    ? formatMailbox(address.name, address.address)
    : `${address.name}: ${address.group.map(formatAddress).join(", ")};`;

const formatAddresses = (addresses: Address | readonly Address[] | undefined) =>
  addresses === undefined ? undefined : [addresses].flat().map(formatAddress).join(", ");

const toBytes = (content: ArrayBuffer | Uint8Array | string) =>
  typeof content === "string" ? new TextEncoder().encode(content) : new Uint8Array(content);

/** The Date header as sent; postal-mime gives `date` already turned to ISO 8601. */
const rawDate = (email: Email) =>
  email.headers.find((header) => header.key === "date")?.value ?? email.date;

/** What becomes of each attachment (#271): read as a file inside, recorded unread, or skipped. */
function attachmentFate(attachment: Attachment, size: number): "read" | "unsupported" | "skip" {
  if (isTnefOrSmime(attachment.filename, attachment.mimeType)) return "unsupported";
  return isInlineImage(attachment, size) ? "skip" : "read";
}

/** An image the HTML shows by its Content-ID (a logo, a signature), small and not attached. */
const isInlineImage = (attachment: Attachment, size: number) =>
  attachment.mimeType.startsWith("image/") &&
  attachment.contentId !== undefined &&
  attachment.disposition !== "attachment" &&
  size <= INLINE_IMAGE_MAX_BYTES;

/**
 * The `.eml` container (postal-mime, which decodes encoded-word headers and the parts' charsets):
 * the headers people cite and the body as text (`messageSegments`), the HTML part chosen over a
 * stub plain part (`chosenBody`) and converted by string rules, never rendered; each attachment,
 * forwarded messages included, as a file inside. Small inline images the HTML shows by Content-ID
 * are skipped, and TNEF (`winmail.dat`) and S/MIME parts are recorded as unsupported without
 * being read (#271). Attachment bytes count toward the tree's uncompressed total.
 */
export const parseEml: ContainerParser = async (bytes, ctx) => {
  let email: Email;
  try {
    email = await PostalMime.parse(bytes, {
      attachmentEncoding: "arraybuffer",
      forceRfc822Attachments: true,
      maxPartCount: ctx.budget.limits.maxEntries,
    });
  } catch (cause) {
    return err(isLimitError(cause) ? PARSE_ERRORS.limit : PARSE_ERRORS.unreadable);
  }
  const attached = email.attachments.map((attachment, i) => {
    const content = toBytes(attachment.content);
    const name = attachment.filename ?? `attachment-${i + 1}`;
    return { attachment, content, name, fate: attachmentFate(attachment, content.byteLength) };
  });
  const segments = messageSegments({
    from: formatAddresses(email.from),
    sender: formatAddresses(email.sender),
    replyTo: formatAddresses(email.replyTo),
    to: formatAddresses(email.to),
    cc: formatAddresses(email.cc),
    date: rawDate(email),
    subject: email.subject,
    messageId: email.messageId,
    inReplyTo: email.inReplyTo,
    references: email.references,
    attachments: attached
      .filter(({ fate }) => fate !== "skip")
      .map(({ name, content }) => ({ name, sizeBytes: content.byteLength })),
    body: await chosenBody(email.text, email.html),
  });
  for (const { attachment, content, name, fate } of attached) {
    if (fate === "skip") continue;
    if (fate === "unsupported") {
      const recorded = ctx.recordUnread(attachment.filename ?? undefined, "unsupported");
      if (!recorded.ok) return recorded;
      continue;
    }
    if (!ctx.budget.takeBytes(content.byteLength)) return err(PARSE_ERRORS.limit);
    const added = await ctx.addChild({
      name,
      bytes: content,
      declaredMediaType: claimedMediaType(attachment.filename, attachment.mimeType),
    });
    if (!added.ok) return added;
  }
  return ok(segments);
};
