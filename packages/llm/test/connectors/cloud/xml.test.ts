import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { parseXml } from "#src/connectors/aws/xml.ts";

describe("the XML of AWS", () => {
  test("elements become objects, and members and items become lists", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <R xmlns="https://example.test/doc">
        <Users>
          <member><Name>Ana &amp; Ben</Name><Arn>arn:x</Arn></member>
          <member><Name>&#67;&#x44;</Name><Tags/></member>
        </Users>
        <Buckets><Bucket><Name>a</Name></Bucket><Bucket><Name>b</Name></Bucket></Buckets>
        <Grant xsi:type="Group > all">yes</Grant>
      </R>`;
    expect(parseXml(xml)).toEqual({
      R: {
        Users: [
          { Name: "Ana & Ben", Arn: "arn:x" },
          { Name: "CD", Tags: "" },
        ],
        Buckets: { Bucket: [{ Name: "a" }, { Name: "b" }] },
        Grant: "yes",
      },
    });
  });

  test("only XML's own five entities are read; a name every object has is not one", () => {
    const text = "&lt;&gt;&amp;&quot;&apos; &constructor; &toString; &__proto__; &other;";
    expect(parseXml(`<a>${text}</a>`)).toEqual({
      a: "<>&\"' &constructor; &toString; &__proto__; &other;",
    });
  });

  test("one member is still a list", () => {
    expect(parseXml("<R><member>1</member></R>")).toEqual({ R: ["1"] });
  });

  test.each([
    ["a document type", '<!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>'],
    ["a comment", "<a><!-- x --></a>"],
    ["an end that does not match", "<a><b></a></b>"],
    ["an end that is missing", "<a><b></b>"],
    ["two roots", "<a/><b/>"],
    ["nothing", ""],
    ["text alone", "hello"],
    ["too deep", `${"<a>".repeat(60)}${"</a>".repeat(60)}`],
  ])("%s is refused", (_, xml) => {
    expect(parseXml(xml)).toBeUndefined();
  });

  test("an entity that XML does not define stays as it is written", () => {
    expect(parseXml("<a>&x;&#x110000;</a>")).toEqual({ a: "&x;&#x110000;" });
  });

  test("fast-check: any text comes back as it was, and any bytes end", () => {
    const escaped = (text: string) =>
      text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    fc.assert(
      fc.property(fc.string(), (text) => {
        expect(parseXml(`<a><b>${escaped(text)}</b></a>`)).toEqual({ a: { b: text.trim() } });
      }),
    );
    fc.assert(
      fc.property(
        fc.string({ unit: fc.constantFrom("<", ">", "/", "a", '"', " ", "=") }),
        (xml) => {
          parseXml(xml);
        },
      ),
    );
  });
});
