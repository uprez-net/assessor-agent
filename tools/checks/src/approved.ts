/**
 * The approved dependency list: BUILD-SPEC, Package decisions, "The full dependency list", and
 * Amendment A4 (the desktop app's webview, decision 0010) decision 0011 (its icons) and
 * decision 0013 (its controls).
 * Defined once here; the root package.json must match it exactly.
 */
export const APPROVED_MANIFEST = {
  engines: { bun: ">=1.4.4" },
  dependencies: {
    commander: "15.1.0",
    "@commander-js/extra-typings": "15.1.0",
    zod: "4.6.7",
    ink: "8.0.0",
    react: "19.3.1",
    "@clack/prompts": "1.9.0",
    openai: "7.74.1",
    unpdf: "3.1.0",
    mammoth: "1.13.1",
    hucre: "1.4.0",
    docx: "9.16.2",
    fflate: "0.8.4",
    "postal-mime": "4.2.1",
    "@kenjiuno/msgreader": "1.29.0",
    // The desktop app's webview (decision 0010, approved 21 December 2026).
    "react-dom": "19.3.1",
    "@tauri-apps/api": "2.13.0",
    // The desktop app's icons (decision 0011, approved 22 December 2026, #276).
    "lucide-react": "1.95.0",
    // The desktop app's controls, shadcn/ui (decision 0013, approved 23 December 2026, #292).
    "radix-ui": "1.9.1",
    "class-variance-authority": "0.7.1",
    clsx: "2.1.1",
    "tailwind-merge": "3.7.3",
  },
  optionalDependencies: { "tesseract.js": "7.0.0", "@tesseract.js-data/eng": "1.0.0" },
  devDependencies: {
    "@biomejs/biome": "2.6.11",
    typescript: "7.0.2",
    "@types/bun": "1.4.5",
    "@types/react": "19.3.4",
    "@types/react-dom": "19.3.0",
    // The desktop app's accessibility checks (decision 0010, approved 21 December 2026).
    "axe-core": "4.14.1",
    "fast-check": "4.11.0",
    // The desktop app's stylesheet, compiled at build time (decision 0013, #292).
    tailwindcss: "4.3.5",
    "tw-animate-css": "1.5.0",
  },
} as const;

/** package.json fields that list dependencies. */
export const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
] as const;

/** The fields of the approved list that the root package.json must hold exactly. */
export const APPROVED_FIELDS = ["dependencies", "optionalDependencies", "devDependencies"] as const;

/** Every approved package name to its exact version. */
export const APPROVED_VERSIONS: ReadonlyMap<string, string> = new Map(
  APPROVED_FIELDS.flatMap((field) => Object.entries(APPROVED_MANIFEST[field])),
);
