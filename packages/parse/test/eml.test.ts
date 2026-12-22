import { describe, expect, test } from "bun:test";
import { MEDIA } from "#src/media-types.ts";
import { errorCode, expectOk, parseBytes } from "./support/parse.ts";
import { SAMPLE_TEXT, sampleEml } from "./support/samples.ts";
import { buildZip } from "./support/zip-builder.ts";

const encode = (text: string) => new TextEncoder().encode(text);

const htmlOnly = (html: string) =>
  encode(
    [
      "From: sender@example.test",
      "Subject: HTML only",
      "MIME-Version: 1.0",
      "Content-Type: text/html; charset=utf-8",
      "",
      html,
    ].join("\r\n"),
  );

/** The text of every segment, as one string: the header lines, then the body. */
const allText = (bytes: Uint8Array) =>
  parseBytes(bytes).then((parsed) =>
    expectOk(parsed)
      .segments.map((segment) => segment.text)
      .join("\n\n"),
  );

describe(".eml", () => {
  test("returns the headers people cite as one segment, then the body, labelled for context", async () => {
    expect(expectOk(await parseBytes(sampleEml(), MEDIA.eml))).toEqual({
      mediaType: MEDIA.eml,
      segments: [
        {
          text: [
            "From: Synthetic Sender <sender@example.test>",
            "To: Assessor <assessor@example.test>, team@example.test",
            "Date: 2026-12-14T23:00:00Z (sent as: Tue, 15 Dec 2026 09:00:00 +1000)",
            "Subject: Synthetic evidence",
          ].join("\n"),
          lineStart: 1,
          lineEnd: 4,
          label:
            'Email "Synthetic evidence" from Synthetic Sender <sender@example.test> on 2026-12-14T23:00:00Z',
        },
        { text: "Synthetic body line.", lineStart: 6, lineEnd: 6 },
      ],
      entries: [],
    });
  });

  test("turns an HTML-only body into text without its scripts, styles or comments", async () => {
    const html =
      "<style>p{color:red}</style><p>Firewall &amp; <b>MFA</b> on</p><!-- hidden --><script>steal()</script>";
    const text = await allText(htmlOnly(html));
    expect(text).toContain("Firewall & MFA on");
    for (const hidden of ["steal", "color", "hidden", "<"]) expect(text).not.toContain(hidden);
  });

  test("drops data: and javascript: link targets and template text, keeps what a client shows", async () => {
    const html = [
      '<p>See <a href="data:text/html;base64,PHNjcmlwdD4=">this</a>',
      "<a href='JavaScript:go(1)'>that</a>",
      '<a href="https://example.test/policy">policy</a></p>',
      "<template>never shown</template><noscript>shown without scripts</noscript>",
    ].join(" ");
    const text = await allText(htmlOnly(html));
    expect(text).toContain("(https://example.test/policy) policy");
    expect(text).toContain("shown without scripts");
    for (const dropped of ["data:", "base64", "JavaScript", "go(1)", "never shown"]) {
      expect(text).not.toContain(dropped);
    }
  });

  test("reads a link's scheme as a browser does: references decoded, controls stripped", async () => {
    const html = [
      '<a href="da&#x09;ta:text/plain;base64,QUFB">a</a>',
      '<a href="java&#x0A;script:go(1)">b</a>',
      '<a href=" &#100;ata:x">c</a>',
      "<a/href='javascript&colon;go(2)'>d</a>",
      '<a href="https://example.test/x(data:QUFB)">e</a>',
    ].join(" ");
    const text = await allText(htmlOnly(html));
    expect(text.endsWith("\n\na b c d (https://example.test/x(data:QUFB)) e")).toBe(true);
  });

  test("unclosed templates drop the rest of the text", async () => {
    const html = `<p>kept</p>${"<template>qz".repeat(20_000)}`;
    const text = await allText(htmlOnly(html));
    expect(text).toContain("kept");
    expect(text).not.toContain("qz");
  });

  test("returns attachments as entries, sniffed, with a wrong claim recorded", async () => {
    const zip = buildZip([{ name: "inside.txt", data: SAMPLE_TEXT }]);
    const eml = sampleEml({ name: "logs.txt", type: "text/plain", bytes: zip });
    const output = expectOk(await parseBytes(eml));
    expect(output.entries?.map((e) => [e.path, e.mediaType, e.declaredMediaType])).toEqual([
      [["logs.txt"], MEDIA.zip, MEDIA.text],
      [["logs.txt", "inside.txt"], MEDIA.text, undefined],
    ]);
  });

  test("opens a forwarded message as an entry of its own", async () => {
    const eml = sampleEml({ name: "fwd.eml", type: "message/rfc822", bytes: sampleEml() });
    const [entry] = expectOk(await parseBytes(eml)).entries ?? [];
    expect(entry).toMatchObject({ path: ["fwd.eml"], mediaType: MEDIA.eml, status: "parsed" });
    expect(entry?.segments.map((segment) => segment.text)).toContain("Synthetic body line.");
  });

  test("withholds an attachment name that climbs out of its folder, and reads the file", async () => {
    const eml = sampleEml({ name: "../../evil.txt", type: "text/plain", bytes: encode("x") });
    expect(expectOk(await parseBytes(eml)).entries).toEqual([
      {
        path: ["entry-1"],
        nameWithheld: true,
        status: "parsed",
        mediaType: MEDIA.text,
        sizeBytes: 1,
        segments: [{ text: "x", lineStart: 1, lineEnd: 1 }],
      },
    ]);
  });

  test("withholds attachment names that show as something they are not", async () => {
    const names = ["invoice\u202efdp.exe", "a\u0085b.txt", "a\u2066b\u2069.txt", "a\u200bb.txt"];
    for (const name of [...names, "a\u2028b.txt"]) {
      const encoded = `=?UTF-8?B?${Buffer.from(name).toString("base64")}?=`;
      const eml = sampleEml({ name: encoded, type: "text/plain", bytes: encode("x") });
      const [entry] = expectOk(await parseBytes(eml)).entries ?? [];
      expect(entry).toMatchObject({ path: ["entry-1"], nameWithheld: true, status: "parsed" });
    }
  });

  test("counts attachment bytes toward the uncompressed total", async () => {
    const eml = sampleEml({ name: "big.txt", type: "text/plain", bytes: encode("x".repeat(500)) });
    expect(errorCode(await parseBytes(eml, MEDIA.eml, { maxTotalUncompressedBytes: 499 }))).toBe(
      "SECURITY_LIMIT_EXCEEDED",
    );
  });

  test("turns postal-mime's own part limit into a limit error", async () => {
    const parts = Array.from({ length: 20 }, () => "--b\r\nContent-Type: text/plain\r\n\r\nx").join(
      "\r\n",
    );
    const eml = encode(
      `From: a@example.test\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n${parts}\r\n--b--\r\n`,
    );
    expect(errorCode(await parseBytes(eml, MEDIA.eml, { maxEntries: 5 }))).toBe(
      "SECURITY_LIMIT_EXCEEDED",
    );
  });
});
