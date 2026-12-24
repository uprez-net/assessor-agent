import {
  ArrowLeftRight,
  Award,
  Bookmark,
  BookOpen,
  ChartColumn,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleCheck,
  CircleQuestionMark,
  CircleX,
  ClipboardCheck,
  Cloud,
  Cpu,
  Download,
  Ellipsis,
  File,
  FileArchive,
  FileText,
  Folder,
  FolderCheck,
  Grid2x2Plus,
  House,
  Image,
  Info,
  KeyRound,
  Laptop,
  ListChecks,
  Lock,
  type LucideIcon,
  Mail,
  Map as MapIcon,
  MessageCircleQuestionMark,
  MessageSquareText,
  Monitor,
  OctagonAlert,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sheet,
  ShieldCheck,
  SlidersHorizontal,
  SquareArrowOutUpRight,
  TriangleAlert,
  Upload,
  Wrench,
  X,
} from "lucide-react";

/**
 * The app's icons (#259, #276): Lucide's outline icons (lucide-react, decision 0011), drawn in
 * `currentColor`, so an icon takes the colour of the text beside it and of each theme. The app
 * names an icon for what it means here; this map is the one place that picks Lucide's drawing
 * for it. An icon only ever stands beside words, so it is hidden from screen readers; a button
 * that shows an icon alone carries its own `aria-label`.
 */
const ICONS = {
  home: House,
  evidence: FolderCheck,
  ask: MessageCircleQuestionMark,
  analysis: ChartColumn,
  review: ClipboardCheck,
  rfi: MessageSquareText,
  memory: Bookmark,
  outputs: Package,
  models: Cpu,
  settings: SlidersHorizontal,
  system: Monitor,
  setup: Wrench,
  add: Plus,
  folder: Folder,
  zip: FileArchive,
  file: File,
  document: FileText,
  spreadsheet: Sheet,
  email: Mail,
  image: Image,
  search: Search,
  map: MapIcon,
  gaps: Grid2x2Plus,
  accept: Check,
  edit: Pencil,
  reject: CircleX,
  export: SquareArrowOutUpRight,
  seal: Award,
  verify: ShieldCheck,
  audit: ListChecks,
  key: KeyRound,
  lock: Lock,
  switch: ArrowLeftRight,
  info: Info,
  help: CircleQuestionMark,
  glossary: BookOpen,
  warning: TriangleAlert,
  error: OctagonAlert,
  success: CircleCheck,
  hosted: Cloud,
  local: Laptop,
  upload: Upload,
  download: Download,
  refresh: RefreshCw,
  close: X,
  more: Ellipsis,
  "chevron-left": ChevronLeft,
  "chevron-right": ChevronRight,
  "chevron-up": ChevronUp,
  "chevron-down": ChevronDown,
} as const satisfies Record<string, LucideIcon>;

/** Every icon the app can draw. */
export type IconName = keyof typeof ICONS;
export const ICON_NAMES = Object.keys(ICONS) as readonly IconName[];

/** One icon, sized to the text around it. Always `aria-hidden`: the words beside it say it. */
export function Icon({ name, className }: { name: IconName; className?: string }) {
  const Drawn = ICONS[name];
  return (
    <Drawn
      className={className === undefined ? "icon" : `icon ${className}`}
      size="1.15em"
      strokeWidth={1.75}
      aria-hidden="true"
      focusable="false"
      data-icon={name}
    />
  );
}
