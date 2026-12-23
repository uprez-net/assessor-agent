# 0013: One design system for the desktop app, on shadcn/ui and Tailwind

- **Status:** accepted (product owner, 23 December 2026: shadcn/ui's packages approved)
- **Tracking:** epic #289, issues #283 to #288, #290 and #292 (milestone v0.6.2)

## Context

The desktop app's look grew in layers: six stylesheets that override each other, browser-default inputs on some screens, rows that overlap at larger text sizes, and several filled buttons competing in one view. The product owner asked for one clear design path, for a dark theme as calm as the Codex app's, and whether shadcn/ui can carry it.

## Options weighed

1. **Add shadcn/ui.** Its components are copied into the repo and styled with Tailwind. Chosen: the product owner approved the packages. The first step (#291) put its token roles and control anatomy on the app's own components; #292 moves the controls onto the real ones.
2. **Follow shadcn's conventions only.** No dependency, but every control stays hand-written. Kept as the first step.
3. **Leave the layers and patch the faults.** The next screen would add another layer. Rejected.

## Decision

- **Tokens.** Every colour is a token in `apps/desktop/src/styles/app.css`, defined for light, dark and high contrast. Names stay as they are; their roles are shadcn's:

| Token here | shadcn's role |
|---|---|
| `--bg`, `--text` | `background`, `foreground` |
| `--surface` | `card`, `popover` |
| `--surface-2`, `--text-muted` | `muted` and `secondary`, `muted-foreground` |
| `--primary`, `--primary-text` | `primary`, `primary-foreground` |
| `--primary-soft` | `accent` (the selected row or item) |
| `--danger`, `--danger-text` | `destructive`, `destructive-foreground` |
| `--border`, `--border-strong`, `--focus` | `border`, `input`, `ring` |
| `--sidebar` | `sidebar` |

- **Colour carries meaning only.** Backgrounds and controls are neutral greys. Colour marks a status, a link, a quoted passage, the keyboard focus or the current sidebar item's group, always beside words.
- **Buttons.** One filled `button` for a view's main action; the rest are `button-quiet`; `button-danger` only for an act that cannot be undone or for Stop.
- **One rule per control**, in `kit.css`, wherever it is used. Each other sheet has one job, named in its first comment.
- **Two layouts.** A screen is a readable column, or it fills the pane and scrolls inside itself (`FILLS_PANE`: Ask and Review).
- **Nothing floats over a control.** Notices are part of the layout and are dismissed by hand.
- `test/contrast.test.ts` holds every theme to WCAG 2.2 AA, and allows no colour outside `app.css`.

## The packages (approved 23 December 2026)

| Dependency | Pinned version | Licence | Where |
|---|---|---|---|
| `radix-ui` | 1.9.1 | MIT | desktop webview (`apps/desktop/src/ui`) |
| `class-variance-authority` | 0.7.1 | Apache-2.0 | desktop webview |
| `clsx` | 2.1.1 | MIT | desktop webview |
| `tailwind-merge` | 3.7.3 | MIT | desktop webview |
| `tailwindcss` | 4.3.5 | MIT | build only (`tools/build/src/tailwind.ts`) |
| `tw-animate-css` | 1.5.0 | MIT | build only |

`tools/checks/src/approved.ts` lists them.

- **Tailwind is compiled by its core package**, plain JavaScript, as a step of the existing Bun build. `@tailwindcss/cli` and `bun-plugin-tailwind` load native binaries, which this repo does not allow.
- **The content security policy does not change.** `style-src 'self'` stays, with no nonce. Radix's select, scroll area and modal scroll lock add `<style>` elements while they run, so the app does not use them: selects, checkboxes and dialogs are the native elements in shadcn's style, and popovers are not modal.
- **One source of colour.** `styles/index.css` gives shadcn's colour names to the tokens in `app.css`. The app's own sheets sit in a layer below the utilities; a test fails if one of their class names is also a Tailwind utility.
