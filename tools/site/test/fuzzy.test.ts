import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { createSearch, excerpt, likeness, mistakes, pieces, wordsOf } from "#src/client/fuzzy.ts";

const entry = (p: string, h: string, t: string) => ({ u: `docs/${p}/#${h}`, p, h, t });

const ENTRIES = [
  entry("Windows", "Install it", "Run the installer. SmartScreen may warn you."),
  entry("Glossary", "Recovery key", "Opens an engagement when the passphrase is lost."),
  entry("Offline machines", "Before you start", "For an air-gapped machine with no network."),
  entry("Providers", "Where the key is kept", "The OS keychain holds it."),
  entry("Glossary", "Seal", "Signs the pack."),
  entry("Settings", "Light and dark", "There is a high contrast theme."),
  entry("Controls", "An example", "ISM-0974 asks for multi-factor authentication."),
  entry("Notes", "Other", "The seal of a pack is mentioned here too."),
];
const search = createSearch(ENTRIES);
const first = (query: string) => search(query)[0]?.entry.h;

describe("the site's search", () => {
  test("finds a word with a mistake in it, whichever kind", () => {
    // Missing, added, wrong and swapped letters.
    for (const query of ["pasphrase", "passphrasse", "passphrabe", "passhprase", "PASSPHRASE"]) {
      expect(first(query)).toBe("Recovery key");
    }
    expect(first("smartscren")).toBe("Install it");
  });

  test("finds unfinished words, other endings and words written apart or together", () => {
    expect(first("instal")).toBe("Install it");
    expect(first("seals")).toBe("Seal");
    expect(first("key chain")).toBe("Where the key is kept");
    expect(first("airgapped")).toBe("Before you start");
    expect(first("air gapped")).toBe("Before you start");
    expect(first("highcontrast")).toBe("Light and dark");
  });

  test("knows other names for the same thing and leaves out words that say nothing", () => {
    expect(first("how do I use a password")).toBe("Recovery key");
    expect(first("where is the seal")).toBe("Seal");
  });

  test("puts a heading before a mention, and needs every word when it can have them", () => {
    expect(search("seal").map((found) => found.entry.h)).toEqual(["Seal", "Other"]);
    expect(search("seal pack mentioned").map((found) => found.entry.h)).toEqual(["Other"]);
    expect(first("seal xyzzyqq")).toBe("Seal");
  });

  test("never takes one number for another, and finds nothing for nonsense", () => {
    expect(first("ISM-0974")).toBe("An example");
    expect(likeness("0974", "0947")).toBe(0);
    expect(search("xyzzyqq")).toEqual([]);
    expect(search("  ?! ")).toEqual([]);
  });
});

describe("counting mistakes", () => {
  test("a letter added, missing, wrong or swapped is one", () => {
    for (const typed of ["seaal", "sel", "seat", "sela"])
      expect(mistakes(typed, "seal", 2).whole).toBe(1);
    expect(mistakes("pasph", "passphrase", 2)).toEqual({ whole: 3, start: 1 });
  });

  test("is the same both ways, none for the same word, and never over the limit by more than one", () => {
    const word = fc.stringMatching(/^[a-e]{1,9}$/);
    fc.assert(
      fc.property(word, word, (a, b) => {
        expect(mistakes(a, b, 2).whole).toBe(mistakes(b, a, 2).whole);
        expect(mistakes(a, a, 2)).toEqual({ whole: 0, start: 0 });
        expect(mistakes(a, b, 2).whole).toBeLessThanOrEqual(3);
      }),
    );
  });
});

describe("showing a result", () => {
  test("marks the words that were found, and loses no text", () => {
    const words = search("pasphrase")[0]?.words ?? new Set<string>();
    expect(pieces("The passphrase is lost.", words)).toEqual([
      { text: "The ", hit: false },
      { text: "passphrase", hit: true },
      { text: " is lost.", hit: false },
    ]);
    fc.assert(
      fc.property(fc.string(), (text) => {
        const all = pieces(text, new Set(wordsOf(text).slice(0, 2)));
        expect(all.map((piece) => piece.text).join("")).toBe(text);
      }),
    );
  });

  test("shows the part of a long text with the words in it", () => {
    const text = `${"Nothing here. ".repeat(40)}The keychain holds the key. ${"More words. ".repeat(40)}`;
    const shown = excerpt(text, new Set(["keychain"]));
    expect(shown).toContain("The keychain holds the key.");
    expect(shown).toMatch(/^… .* …$/);
    expect(shown.length).toBeLessThan(190);
  });
});
