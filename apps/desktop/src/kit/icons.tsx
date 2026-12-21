/**
 * The app's icons (#259): hand-written 24×24 outline paths drawn in `currentColor`, so an icon
 * takes the colour of the text beside it and of each theme. No icon library: every shape is here.
 * An icon only ever stands beside words, so it is hidden from screen readers; a button that shows
 * an icon alone carries its own `aria-label`.
 */

/** A circle as a path, so every icon is a list of paths. */
function circle(cx: number, cy: number, r: number): string {
  return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
}

const PAGE = "M6 3h9l5 5v13H6Z";
const PAGE_FOLD = "M15 3v5h5";
const RING = circle(12, 12, 9);

const PATHS = {
  home: ["M3 11 12 4l9 7", "M5 10v10h5v-6h4v6h5V10"],
  evidence: [
    "M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z",
    "m9 13 2 2 4-4",
  ],
  ask: ["M4 5h16v11H9l-4 4v-4H4Z", "M10 9a2 2 0 1 1 3 1.7c-.6.4-1 .8-1 1.3", "M12 14h.01"],
  analysis: ["M4 20h16", "M7 16v-5", "M12 16V7", "M17 16V9"],
  review: ["M8 4h8v3H8Z", "M8 5H5v16h14V5h-3", "m9 14 2 2 4-4"],
  rfi: ["M4 4h16v12H8l-4 4Z", "M8 9h8", "M8 12h5"],
  memory: ["M6 3h12v18l-6-4-6 4Z", "M9 8h6"],
  outputs: ["M3 7l9-4 9 4v10l-9 4-9-4Z", "m3 7 9 4 9-4", "M12 11v10"],
  models: [
    "M7 7h10v10H7Z",
    "M10 3v4",
    "M14 3v4",
    "M10 17v4",
    "M14 17v4",
    "M3 10h4",
    "M3 14h4",
    "M17 10h4",
    "M17 14h4",
  ],
  settings: [
    "M4 6h7",
    "M15 6h5",
    circle(13, 6, 2),
    "M4 12h2",
    "M10 12h10",
    circle(8, 12, 2),
    "M4 18h10",
    "M18 18h2",
    circle(16, 18, 2),
  ],
  system: ["M3 4h18v12H3Z", "M8 20h8", "M12 16v4"],
  setup: ["M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4Z"],
  add: ["M12 5v14", "M5 12h14"],
  folder: ["M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z"],
  zip: [PAGE, PAGE_FOLD, "M10 3v2", "M10 7v2", "M10 11v2", "M9 15h2v3H9Z"],
  file: [PAGE, PAGE_FOLD],
  document: [PAGE, PAGE_FOLD, "M9 13h7", "M9 17h5"],
  spreadsheet: ["M4 4h16v16H4Z", "M4 10h16", "M4 15h16", "M10 4v16"],
  email: ["M3 6h18v12H3Z", "m3 7 9 6 9-6"],
  image: ["M3 5h18v14H3Z", "m3 16 5-5 4 4 3-3 6 6", circle(16, 9, 1.5)],
  search: [circle(11, 11, 6), "m20 20-4.5-4.5"],
  map: ["M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Z", "M9 4v14", "M15 6v14"],
  gaps: ["M4 4h7v7H4Z", "M13 4h7v7h-7Z", "M4 13h7v7H4Z", "M16.5 14v5", "M14 16.5h5"],
  accept: ["m5 12 5 5 9-10"],
  edit: ["M4 20h4L19 9l-4-4L4 16Z", "m13.5 6.5 4 4"],
  reject: [RING, "m9 9 6 6", "m15 9-6 6"],
  export: ["M14 4h6v6", "M20 4 11 13", "M18 14v6H4V6h6"],
  seal: [circle(12, 9, 6), "M8.5 13.5 7 21l5-3 5 3-1.5-7.5"],
  verify: ["M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6Z", "m8.5 12 2.5 2.5 4.5-5"],
  audit: ["M9 6h11", "M9 12h11", "M9 18h11", "m3 6 1 1 2-2", "m3 12 1 1 2-2", "m3 18 1 1 2-2"],
  key: [circle(8, 15, 4), "m11 12 9-9", "m17 6 3 3", "m15 8 2 2"],
  lock: ["M6 11h12v10H6Z", "M8 11V7a4 4 0 0 1 8 0v4"],
  switch: ["M4 8h14", "m15 5 3 3-3 3", "M20 16H6", "m9 13-3 3 3 3"],
  info: [RING, "M12 11v5", "M12 8h.01"],
  help: [RING, "M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.2", "M12 17h.01"],
  glossary: ["M4 5a2 2 0 0 1 2-2h14v16H6a2 2 0 0 0-2 2Z", "M4 21a2 2 0 0 1 2-2h14"],
  warning: ["M12 3 2 20h20Z", "M12 9v5", "M12 17h.01"],
  error: ["M8 3h8l5 5v8l-5 5H8l-5-5V8Z", "M12 8v5", "M12 16h.01"],
  success: [RING, "m8 12 3 3 5-6"],
  hosted: ["M7 18h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.5 1.5A3.3 3.3 0 0 0 7 18Z"],
  local: ["M5 5h14v10H5Z", "M3 19h18l-2-4H5Z"],
  upload: ["M12 16V4", "m7 9 5-5 5 5", "M4 20h16"],
  refresh: ["M20 11a8 8 0 1 0-2.3 5.7", "M20 4v7h-7"],
  close: ["M6 6l12 12", "M18 6 6 18"],
  more: [circle(6, 12, 1), circle(12, 12, 1), circle(18, 12, 1)],
  "chevron-left": ["m15 6-6 6 6 6"],
  "chevron-right": ["m9 6 6 6-6 6"],
  "chevron-up": ["m6 15 6-6 6 6"],
  "chevron-down": ["m6 9 6 6 6-6"],
} as const satisfies Record<string, readonly string[]>;

/** Every icon the app can draw. */
export type IconName = keyof typeof PATHS;
export const ICON_NAMES = Object.keys(PATHS) as readonly IconName[];

/** One icon, sized to the text around it. Always `aria-hidden`: the words beside it say it. */
export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg
      className={className === undefined ? "icon" : `icon ${className}`}
      viewBox="0 0 24 24"
      width="1.15em"
      height="1.15em"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      data-icon={name}
    >
      {PATHS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
