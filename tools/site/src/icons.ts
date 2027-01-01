import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { InstallerFormat } from "@aa/core";
import type { Target } from "@aa/tools-build/targets";
import { Html, html } from "#src/html.ts";

/** The marks of systems and GitHub, from Simple Icons 12.4.0 (CC0). They are filled shapes. */
export type Mark =
  | "windows"
  | "apple"
  | "linux"
  | "debian"
  | "ubuntu"
  | "fedora"
  | "redhat"
  | "alpinelinux"
  | "github";

/** The drawings in `icons/`, by name. Lucide's (ISC), which the app uses too, are outlines. */
const FOLDERS = { brands: "icon", lucide: "icon line" } as const;

const drawings = new Map(
  Object.entries(FOLDERS).flatMap(([folder, look]) => {
    const path = join(import.meta.dir, "..", "icons", folder);
    return readdirSync(path)
      .filter((file) => file.endsWith(".svg"))
      .map((file): [string, Html] => {
        const inside = /<svg[^>]*>(?:<title>[^<]*<\/title>)?(.*)<\/svg>/s;
        const shapes = inside.exec(readFileSync(join(path, file), "utf8"))?.[1] ?? "";
        const svg = html`<svg class="${look}" viewBox="0 0 24 24">${new Html(shapes)}</svg>`;
        return [file.replace(/\.svg$/, ""), svg];
      });
  }),
);

/**
 * Icons drawn in the text's own colour. The words beside them say the same, so they are hidden
 * from a screen reader. A name with no drawing is a mistake in the code, and stops the build.
 */
export function icons(...names: readonly string[]): Html {
  if (names.length === 0) return new Html("");
  const drawn = names.map((name) => {
    const drawing = drawings.get(name);
    if (drawing === undefined) throw new Error(`no icon named ${name} in tools/site/icons`);
    return drawing;
  });
  return html`<span class="icons" aria-hidden="true">${drawn}</span>`;
}

/** The systems a file for `target` is for; a package names its distributions, not Linux alone. */
export function marksOf(target: Target, format?: InstallerFormat): readonly Mark[] {
  if (target.startsWith("bun-windows-")) return ["windows"];
  if (target.startsWith("bun-darwin-")) return ["apple"];
  if (target.endsWith("-musl")) return ["alpinelinux"];
  if (format === "deb") return ["debian", "ubuntu"];
  if (format === "rpm") return ["fedora", "redhat"];
  return ["linux"];
}
