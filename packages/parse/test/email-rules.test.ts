import { describe, expect, test } from "bun:test";
import { chosenBody } from "#src/email/body.ts";
import { splitQuoted } from "#src/email/quoted.ts";
import { MEDIA } from "#src/media-types.ts";
import { readFixture } from "./support/fixtures.ts";
import { expectOk, parseBytes } from "./support/parse.ts";

/**
 * The email rules of #271 (audit I2 to I6), on synthetic mails in `fixtures/mail/`: the HTML part
 * over a stub plain part, the full header (ids, thread, attachments, ISO date with the original),
 * encoded words and Latin-1 and Windows-1252 bodies decoded, an HTML-only message read, quoted text kept apart, inline images skipped, and
 * TNEF and S/MIME parts recorded unread.
 */
const parsed = async (name: string) =>
  expectOk(await parseBytes(await readFixture(`mail/${name}`), MEDIA.eml));

describe("email body and header", () => {
  test("a plain part that only says 'view in your browser' gives way to the HTML part", async () => {
    const { segments } = await parsed("stub-text-html.eml");
    const text = segments.map((segment) => segment.text).join("\n\n");
    expect(text).toContain("Critical patches were applied within 48 hours");
    expect(text).not.toContain("View this email in your browser");
    // The encoded-word subject is decoded, and the date shown as ISO 8601 with the original.
    expect(segments[0]?.text).toContain("Subject: Patching report – November");
    expect(segments[0]?.text).toContain(
      "Date: 2026-11-02T22:15:00Z (sent as: Tue, 3 Nov 2026 09:15:00 +1100)",
    );
    expect(segments[0]?.label).toBe(
      'Email "Patching report – November" from Synthetic Newsletter <news@example.test> on 2026-11-02T22:15:00Z thread <news-1@example.test>',
    );
  });

  test("an HTML-only message is read as text, its Windows-1252 body decoded", async () => {
    const { segments } = await parsed("html-only-cp1252.eml");
    const text = segments.map((segment) => segment.text).join("\n\n");
    expect(text).toContain("SYNTHETIC TEST DATA \u2013 not real.");
    expect(text).toContain(
      "The quarter\u2019s badge audit found 3 inactive badges; all were revoked on 17 November.",
    );
    expect(text).not.toContain("<p>");
  });

  test("a reply keeps its ids and its thread's root, decodes Latin-1, and sets the quote apart", async () => {
    const { segments } = await parsed("quoted-thread.eml");
    const header = segments[0]?.text ?? "";
    expect(header).toContain("Message-ID: <msg-3@example.test>");
    expect(header).toContain("In-Reply-To: <msg-2@example.test>");
    expect(header).toContain("References: <msg-1@example.test> <msg-2@example.test>");
    expect(header).toContain("Thread: <msg-1@example.test>");
    const own = segments.filter((segment) => segment.quoted === undefined).slice(1);
    expect(own.map((segment) => segment.text)).toEqual([
      "The restore test passed on 2 November; the résumé is attached to SYN-77.",
      "Regards,\nAnn",
    ]);
    const [quoted, ...more] = segments.filter((segment) => segment.quoted === true);
    expect(more).toEqual([]);
    expect(quoted?.text.startsWith("On Tue, 3 Nov 2026 at 16:00, Ben Ito")).toBe(true);
    expect(quoted?.text).toContain(">> The restore test is scheduled for Monday.");
  });

  test("an inline logo is skipped, TNEF and S/MIME are recorded unread, a real attachment is read", async () => {
    const { segments, entries } = await parsed("forward-attachments.eml");
    expect(entries?.map((entry) => [entry.path[0], entry.status])).toEqual([
      ["winmail.dat", "unsupported"],
      ["smime.p7s", "unsupported"],
      ["change-record.txt", "parsed"],
    ]);
    const header = segments[0]?.text ?? "";
    expect(header).toContain("Attachments: winmail.dat (");
    expect(header).toContain("change-record.txt (");
    expect(header).not.toContain("logo.png");
    // The forwarded block of the HTML-only body is quoted text, apart from the message's own.
    const quoted = segments.find((segment) => segment.quoted === true);
    expect(quoted?.text).toContain("CHG-12 opens port 443");
    const own = segments.filter((segment) => segment.quoted === undefined);
    expect(own.map((segment) => segment.text).join("\n")).toContain(
      "Please review the firewall change",
    );
  });
});

describe("chosenBody", () => {
  test("a stub plain part is kept when the HTML part has no readable text", async () => {
    const plain = "Patching is approved. View this in your browser.";
    expect(await chosenBody(plain, "<template><p>hidden</p></template>")).toBe(plain);
  });
});

describe("splitQuoted", () => {
  test.each([
    [["Own text.", "", "-----Original Message-----", "From: A"], 2],
    [["Own text.", "From: Change Board", "Sent: Monday", "Subject: x"], 1],
    [["Own text.", "On Tue, 3 Nov 2026, Ann Lee", "<ann@example.test> wrote:", "> quoted"], 1],
    [["Own text.", "> a", "> b", "> c", "> d"], 1],
    [["> inline question", "My answer.", "> second question", "Second answer."], 4],
    [["From: the first line is not a quote", "Sent: today"], 2],
    [["Begin forwarded message:", "From: A"], 0],
  ])("%p is quoted from line %p", (lines, at) => expect(splitQuoted(lines)).toBe(at));
});
