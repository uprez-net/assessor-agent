import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { InstallerFormat } from "@aa/core";
import type { Target } from "@aa/tools-build/targets";
import { Html, html } from "#src/html.ts";

/** The marks in `icons/`, from Simple Icons 12.4.0 (CC0; docs/website.md). */
const MARKS = {
  windows: "Windows",
  apple: "macOS",
  linux: "Linux",
  debian: "Debian",
  ubuntu: "Ubuntu",
  fedora: "Fedora",
  redhat: "Red Hat",
  alpinelinux: "Alpine",
} as const;

export type Mark = keyof typeof MARKS;

const FOLDER = join(import.meta.dir, "..", "icons");
const drawings = new Map(
  (Object.keys(MARKS) as Mark[]).map((mark) => {
    const path = /<path d="([^"]+)"/.exec(readFileSync(join(FOLDER, `${mark}.svg`), "utf8"))?.[1];
    if (path === undefined) throw new Error(`icons/${mark}.svg has no path`);
    return [mark, path];
  }),
);

/** Marks drawn in the text's own colour. The words beside them say the same, so they are hidden. */
export const icons = (marks: readonly Mark[]): Html =>
  marks.length === 0
    ? new Html("")
    : html`<span class="icons" aria-hidden="true">${marks.map(
        (mark) =>
          html`<svg class="icon" viewBox="0 0 24 24"><path d="${drawings.get(mark)}"/></svg>`,
      )}</span>`;

/** The systems a file for `target` is for; a package names its distributions, not Linux alone. */
export function marksOf(target: Target, format?: InstallerFormat): readonly Mark[] {
  if (target.startsWith("bun-windows-")) return ["windows"];
  if (target.startsWith("bun-darwin-")) return ["apple"];
  if (target.endsWith("-musl")) return ["alpinelinux"];
  if (format === "deb") return ["debian", "ubuntu"];
  if (format === "rpm") return ["fedora", "redhat"];
  return ["linux"];
}
