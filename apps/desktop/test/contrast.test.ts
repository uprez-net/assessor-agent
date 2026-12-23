import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * WCAG 2.2 AA for every theme (P14-T4): text tokens reach 4.5:1 on every background they are
 * drawn on, and control borders and the focus ring reach 3:1. The tokens are read from the
 * stylesheet itself, so a change of colour that breaks contrast fails here.
 */

const STYLES = join(import.meta.dir, "..", "src", "styles");
const css = readFileSync(join(STYLES, "app.css"), "utf8");
const THEMES = ["light", "dark", "contrast"] as const;

function tokensOf(theme: string): Record<string, string> {
  const start = css.indexOf(`[data-theme="${theme}"] {`);
  if (start < 0) throw new Error(`no block for ${theme}`);
  const block = css.slice(start, css.indexOf("}", start));
  const tokens: Record<string, string> = {};
  for (const [, name, value] of block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6});/g))
    tokens[name as string] = value as string;
  return tokens;
}

function luminance(hex: string): number {
  const channel = (at: number) => {
    const c = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const BACKGROUNDS = ["bg", "sidebar", "surface", "surface-2"];
/** Tinted backgrounds for banners, cards, badges and the current nav item (#259). */
const SOFT = ["primary-soft", "ok-soft", "warning-soft", "danger-soft", "info-soft"];
const TEXT = ["text", "text-muted", "ok", "warning", "danger", "info", "primary", "secondary"];
/** Each nav group's tint, drawn as icons and text on the sidebar and on the soft tints. */
const TINTS = ["tint-engagement", "tint-work", "tint-deliver", "tint-app"];

describe("the themes' contrast", () => {
  test("the ratio matches WCAG's own worked values", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
  });

  for (const theme of THEMES) {
    const t = tokensOf(theme);
    test(`${theme}: every text token reaches 4.5:1 on every background`, () => {
      for (const fg of TEXT)
        for (const bg of BACKGROUNDS) {
          const ratio = contrast(t[fg] as string, t[bg] as string);
          expect({ theme, fg, bg, ok: ratio >= 4.5 }).toEqual({ theme, fg, bg, ok: true });
        }
    });
    test(`${theme}: every text token and group tint reaches 4.5:1 on every soft tint`, () => {
      for (const fg of [...TEXT, ...TINTS])
        for (const bg of SOFT) {
          const ratio = contrast(t[fg] as string, t[bg] as string);
          expect({ theme, fg, bg, ok: ratio >= 4.5 }).toEqual({ theme, fg, bg, ok: true });
        }
    });
    test(`${theme}: each nav group's tint reaches 4.5:1 on every background`, () => {
      for (const fg of TINTS)
        for (const bg of BACKGROUNDS) {
          const ratio = contrast(t[fg] as string, t[bg] as string);
          expect({ theme, fg, bg, ok: ratio >= 4.5 }).toEqual({ theme, fg, bg, ok: true });
        }
    });
    test(`${theme}: a quoted passage reads on its highlight, which stands out from the page`, () => {
      expect(contrast(t["mark-text"] as string, t.mark as string)).toBeGreaterThanOrEqual(4.5);
      expect(t.mark).not.toBe(t.bg);
    });
    test(`${theme}: button text, control borders and the focus ring are readable`, () => {
      expect(contrast(t["accent-text"] as string, t.accent as string)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t["primary-text"] as string, t.primary as string)).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(contrast(t["danger-text"] as string, t.danger as string)).toBeGreaterThanOrEqual(4.5);
      for (const bg of BACKGROUNDS) {
        expect(contrast(t["border-strong"] as string, t[bg] as string)).toBeGreaterThanOrEqual(3);
        expect(contrast(t.focus as string, t[bg] as string)).toBeGreaterThanOrEqual(3);
        expect(contrast(t.accent as string, t[bg] as string)).toBeGreaterThanOrEqual(3);
        expect(contrast(t.primary as string, t[bg] as string)).toBeGreaterThanOrEqual(3);
      }
    });
  }

  test("each theme defines the same tokens, and the kit's styles use no colour of their own", () => {
    const names = THEMES.map((theme) => Object.keys(tokensOf(theme)).sort());
    expect(names[1]).toEqual(names[0] as string[]);
    expect(names[2]).toEqual(names[0] as string[]);
    for (const sheet of ["kit.css", "screens.css", "look.css", "layout.css", "setup.css"]) {
      const text = readFileSync(join(STYLES, sheet), "utf8");
      expect(text.match(/#[0-9a-f]{3,8}\b/gi)).toBeNull();
    }
  });
});
