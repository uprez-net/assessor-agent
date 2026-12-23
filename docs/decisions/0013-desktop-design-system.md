# 0013: One design system for the desktop app, on shadcn's conventions without its packages

- **Status:** proposed (for the product owner, 23 December 2026)
- **Tracking:** epic #289, issues #283 to #288 and #290 (milestone v0.6.2)

## Context

The desktop app's look grew in layers: six stylesheets that override each other, browser-default inputs on some screens, rows that overlap at larger text sizes, and several filled buttons competing in one view. The product owner asked for one clear design path, for a dark theme as calm as the Codex app's, and whether shadcn/ui can carry it.

## Options weighed

1. **Add shadcn/ui.** It is copied-in source, but the source needs Tailwind and a build step for it, `radix-ui`, `class-variance-authority`, `clsx`, `tailwind-merge` and `tw-animate-css`. Each is a new dependency to approve and audit. Several Radix parts (select, scroll area, the dialog's scroll lock) also add `<style>` elements while running, which the app's `style-src 'self'` policy blocks; allowing them would weaken decision 0010's security model.
2. **Follow shadcn's conventions on the app's own components.** Same token roles, control variants and component anatomy, drawn with native `<dialog>`, `<select>` and `<details>`. No dependency, no policy change. Chosen.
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

## If shadcn/ui is wanted later

The token roles already match, so its components could replace the app's own one at a time. That needs approval for the packages above and an answer for the run-time `<style>` elements, such as a nonce, that keeps `style-src` strict.
