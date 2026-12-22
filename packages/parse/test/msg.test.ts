import { describe, expect, test } from "bun:test";
import MsgReaderModule from "@kenjiuno/msgreader";
import { cfbChains } from "#src/email/cfb-chains.ts";
import { MAX_DIRECTORY_ENTRIES } from "#src/email/cfb-tree.ts";
import { msgReaderClass } from "#src/email/msg-reader.ts";
import { MEDIA } from "#src/media-types.ts";
import { buildMsg, difatLoopMsg, directoryEntries, sharedChainMsg } from "./support/msg-builder.ts";
import { doublingDirectoryMsg, sharedSubtreeMsg } from "./support/msg-dag.ts";
import { errorCode, expectOk, parseBytes } from "./support/parse.ts";
import { SAMPLE_TEXT, SAMPLE_TEXT_SEGMENT, sampleMsg } from "./support/samples.ts";
import { buildZip } from "./support/zip-builder.ts";

const encode = (text: string) => new TextEncoder().encode(text);

describe(".msg", () => {
  test("returns sender and subject, then the body, labelled for context; attachments as entries", async () => {
    expect(expectOk(await parseBytes(sampleMsg(), MEDIA.msg))).toEqual({
      mediaType: MEDIA.msg,
      segments: [
        {
          text: `From: Synthetic Sender <sender@example.test>\nSubject: Synthetic msg subject\nAttachments: note.txt (${SAMPLE_TEXT.length} B)`,
          lineStart: 1,
          lineEnd: 3,
          label: 'Email "Synthetic msg subject" from Synthetic Sender <sender@example.test>',
        },
        { text: "Synthetic msg body", lineStart: 5, lineEnd: 5 },
      ],
      entries: [
        {
          path: ["note.txt"],
          status: "parsed",
          mediaType: MEDIA.text,
          sizeBytes: SAMPLE_TEXT.length,
          segments: [SAMPLE_TEXT_SEGMENT],
        },
      ],
    });
  });

  test("sniffs attachments: a zip named .txt is opened and the claim recorded", async () => {
    const zip = buildZip([{ name: "a.txt", data: "a" }]);
    const msg = buildMsg({ subject: "s", attachments: [{ name: "notes.txt", data: zip }] });
    const entries = expectOk(await parseBytes(msg)).entries ?? [];
    expect(entries.map((e) => [e.path, e.mediaType, e.declaredMediaType])).toEqual([
      [["notes.txt"], MEDIA.zip, MEDIA.text],
      [["notes.txt", "a.txt"], MEDIA.text, undefined],
    ]);
  });

  test("withholds an unsafe attachment name and counts attachment bytes", async () => {
    const msg = buildMsg({
      subject: "s",
      attachments: [{ name: "C:\\evil.txt", data: encode("x") }],
    });
    expect(expectOk(await parseBytes(msg)).entries?.[0]).toMatchObject({
      path: ["entry-1"],
      nameWithheld: true,
      status: "parsed",
    });
    const big = buildMsg({
      subject: "s",
      attachments: [{ name: "a.txt", data: encode("x".repeat(100)) }],
    });
    expect(errorCode(await parseBytes(big, MEDIA.msg, { maxTotalUncompressedBytes: 99 }))).toBe(
      "SECURITY_LIMIT_EXCEEDED",
    );
  });

  test("a broken message fails cleanly; a compound file that is no message is unsupported", async () => {
    const broken = sampleMsg();
    new DataView(broken.buffer).setUint32(0x30, 0xfffffffe, true); // no directory sector
    expect(errorCode(await parseBytes(broken, MEDIA.msg))).toBe("INTERNAL_PARSE_FAILED");
    const output = expectOk(await parseBytes(sampleMsg().slice(0, 512), MEDIA.msg));
    expect(output).toEqual({
      mediaType: MEDIA.cfb,
      declaredMediaType: MEDIA.msg,
      segments: [],
    });
  });

  test("a header that claims more sectors than the file has is unreadable, before msgreader", async () => {
    const patched = (patch: (header: DataView) => void) => {
      const bytes = sampleMsg();
      patch(new DataView(bytes.buffer));
      return parseBytes(bytes, MEDIA.msg);
    };
    // FAT, mini-FAT and DIFAT sector counts, then the directory's first sector.
    for (const at of [0x2c, 0x40, 0x48, 0x30]) {
      const code = errorCode(await patched((h) => h.setUint32(at, 0x7fffffff, true)));
      expect(code).toBe("INTERNAL_PARSE_FAILED");
    }
    const badShift = await patched((h) => h.setUint16(0x1e, 13, true));
    expect(errorCode(badShift)).toBe("INTERNAL_PARSE_FAILED");
  });

  test("the chain check stands alone: it checks the header itself, and caps the directory", () => {
    const started = performance.now();
    expect(cfbChains(difatLoopMsg())).toBe("broken");
    expect(performance.now() - started).toBeLessThan(1_000);
    const msg = sampleMsg();
    expect(cfbChains(msg)).toBe("ok");
    // The sample's directory fills several sectors of 4 entries; a cap of one sector is excess.
    expect(cfbChains(msg, 4)).toBe("excess");
    expect(cfbChains(msg, MAX_DIRECTORY_ENTRIES)).toBe("ok");
  });

  test("refuses streams that share sectors as a bomb, before msgreader reads them", async () => {
    for (const size of [64 * 1024, 1_000]) {
      // Each attachment on its own chain parses; the same file with the chains shared does not.
      const honest = buildMsg({
        subject: "s",
        attachments: [0, 1, 2].map((i) => ({ name: `a${i}.bin`, data: new Uint8Array(size) })),
      });
      expect(expectOk(await parseBytes(honest, MEDIA.msg)).entries).toHaveLength(3);
      const shared = sharedChainMsg(3, size);
      expect(errorCode(await parseBytes(shared, MEDIA.msg))).toBe("SECURITY_LIMIT_EXCEEDED");
    }
  });

  test("refuses storages that share a subtree as a bomb, before msgreader reads them", async () => {
    for (const embedded of [false, true]) {
      // One storage reaching the stream parses; fifty reaching it through one shared link do not.
      expect(errorCode(await parseBytes(sharedSubtreeMsg(1, 64 * 1024, embedded)))).toBe("ok");
      const shared = sharedSubtreeMsg(50, 64 * 1024, embedded);
      expect(errorCode(await parseBytes(shared, MEDIA.msg))).toBe("SECURITY_LIMIT_EXCEEDED");
    }
  });

  test("refuses a directory whose storages double at each level, in time linear in the file", async () => {
    const started = performance.now();
    const doubling = doublingDirectoryMsg(30);
    expect(errorCode(await parseBytes(doubling, MEDIA.msg))).toBe("SECURITY_LIMIT_EXCEEDED");
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  test("a directory link to no entry is unreadable, before msgreader", async () => {
    const msg = sampleMsg();
    const [subject] = directoryEntries(msg, "__substg1.0_0037001F");
    new DataView(msg.buffer).setInt32((subject as number) + 0x48, 0x7fff, true);
    expect(errorCode(await parseBytes(msg, MEDIA.msg))).toBe("INTERNAL_PARSE_FAILED");
  });

  test("a stream longer than its sector chain is unreadable, before msgreader", async () => {
    const msg = buildMsg({
      subject: "s",
      attachments: [{ name: "a.bin", data: new Uint8Array(64 * 1024) }],
    });
    const [stream] = directoryEntries(msg, "__substg1.0_37010102");
    new DataView(msg.buffer).setUint32((stream as number) + 0x78, 0x7fff0000, true);
    expect(errorCode(await parseBytes(msg, MEDIA.msg))).toBe("INTERNAL_PARSE_FAILED");
  });

  test("takes msgreader's class whether the default import is the class or module.exports", () => {
    expect(msgReaderClass(MsgReaderModule)).toBe(MsgReaderModule);
    expect(msgReaderClass({ default: MsgReaderModule })).toBe(MsgReaderModule);
  });
});
