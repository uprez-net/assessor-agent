import { describe, expect, test } from "bun:test";
import { MAX_QUERY_TOKENS } from "@aa/store";
import { errorCode, unwrap } from "@aa/store/testing";
import fc from "fast-check";
import { identifierQueries, parseQuery, queryTokens } from "#src/query.ts";

describe("parseQuery", () => {
  test("finds an identifier's typed phrase once, including repeated numeric parts", () => {
    fc.assert(
      fc.property(fc.nat(9999), fc.nat(9999), (a, b) => {
        const id = `AC-${a}-${b}-${a}`;
        expect(identifierQueries(`status ${a} (${id}) and ${id}; ${b} status`, 8)).toEqual([
          unwrap(parseQuery(id)),
        ]);
      }),
    );
  });
  test("makes words terms, and quoted text and split words phrases", () => {
    expect(unwrap(parseQuery('patching "multi factor authentication" AES-256 ISM-1234'))).toEqual({
      terms: ["patching", "ism-1234"],
      phrases: [
        ["multi", "factor", "authentication"],
        ["aes", "256"],
      ],
    });
  });

  test("takes curly quotes, an unclosed quote, a quoted single word and repeats once", () => {
    expect(unwrap(parseQuery('“essential eight” “mfa” MFA mfa "tls 1.3'))).toEqual({
      terms: ["mfa"],
      phrases: [
        ["essential", "eight"],
        ["tls", "1.3"],
      ],
    });
  });

  test("reads `ISM 1173` with a space, quoted or not, as the id; a longer number is not one", () => {
    expect(unwrap(parseQuery("ISM 1173 ism  0421"))).toEqual({
      terms: ["ism-1173", "ism-0421"],
      phrases: [],
    });
    expect(unwrap(parseQuery('"ISM 1173 applies"')).phrases).toEqual([["ism-1173", "applies"]]);
    expect(unwrap(parseQuery("ISM 12345")).terms).toEqual(["ism", "12345"]);
  });

  test("lists every distinct token the index needs", () => {
    const query = unwrap(parseQuery('"two weeks" weeks ISM-1690'));
    expect(queryTokens(query).sort()).toEqual(["ism-1690", "two", "weeks"]);
  });

  test("refuses a query with no words, or too many different ones", () => {
    expect(errorCode(parseQuery(""))).toBe("USER_INVALID_ARGUMENT");
    expect(errorCode(parseQuery(' "" -- ... '))).toBe("USER_INVALID_ARGUMENT");
    const many = Array.from({ length: MAX_QUERY_TOKENS + 1 }, (_, n) => `w${n}`).join(" ");
    expect(errorCode(parseQuery(many))).toBe("USER_INVALID_ARGUMENT");
    const enough = Array.from({ length: MAX_QUERY_TOKENS }, (_, n) => `w${n}`).join(" ");
    expect(unwrap(parseQuery(enough)).terms).toHaveLength(MAX_QUERY_TOKENS);
  });
});
