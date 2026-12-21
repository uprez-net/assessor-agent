/** Licence policy for every installed package (BUILD-SPEC, Package decisions). */

/** SPDX ids of permissive licences. Anything else, including copyleft or unknown, fails. */
export const ALLOWED_LICENCES: ReadonlySet<string> = new Set([
  "MIT",
  "MIT-0",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "ISC",
  "0BSD",
  "BlueOak-1.0.0",
  "CC0-1.0",
  "Unlicense",
  "Python-2.0",
  "PSF-2.0",
  "Zlib",
  "CC-BY-4.0",
]);

/**
 * Packages whose package.json licence field is not a valid SPDX expression, with the licence
 * read from the package's own LICENSE file. An override applies only while the package still
 * declares exactly `declared`, so a changed licence is checked again.
 */
export const LICENCE_OVERRIDES: ReadonlyMap<
  string,
  { declared: string; spdx: string; reason: string }
> = new Map([
  [
    "duck@0.1.12",
    {
      declared: "BSD",
      spdx: "BSD-2-Clause",
      reason: "LICENSE file is the two-clause BSD text (Michael Williamson, 2013)",
    },
  ],
]);

/**
 * Packages allowed under a licence outside the allow-list, one exact version each, approved by
 * the product owner for one use only. An exception applies only while the package still declares
 * exactly `spdx`; each is also an approved devDependency, so it never ships in a binary.
 */
export const LICENCE_EXCEPTIONS: ReadonlyMap<string, { spdx: string; reason: string }> = new Map([
  [
    "axe-core@4.14.1",
    {
      spdx: "MPL-2.0",
      reason:
        "the desktop app's automated accessibility checks, test only (decision 0010, approved 21 December 2026)",
    },
  ],
]);
