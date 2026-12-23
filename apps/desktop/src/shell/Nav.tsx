import appIcon from "#src/assets/app-icon-64.png";
import { Tooltip } from "#src/kit/Help.tsx";
import { Icon } from "#src/kit/icons.tsx";
import { paletteKeyLabel } from "#src/kit/keys.ts";
import { useApp, useAppState, useSettings, useUi } from "#src/shell/context.ts";
import { NEEDS_ENGAGEMENT, navGroups, SCREEN_ICONS, SCREEN_LABELS } from "#src/shell/labels.ts";
import type { Screen } from "#src/state/controller.ts";

/**
 * The left navigation (#255, #284): a button that opens the command palette, then the screens in
 * four groups, each with its heading, its tint (on the current item) and an icon per screen. Screens that need an engagement say so while none is open; first-run setup is
 * listed until it is done, then reached from Settings and System.
 */
export function Nav() {
  const app = useApp();
  const setupDone = useSettings((settings) => settings.setupDone);
  return (
    <nav className="nav" aria-label="Screens">
      <p className="nav-brand">
        <img src={appIcon} alt="" width={24} height={24} /> Assessor Agent
      </p>
      <button
        type="button"
        className="nav-search"
        aria-haspopup="dialog"
        onClick={() => app.ui.set((ui) => ({ ...ui, palette: true }))}
      >
        <Icon name="search" />
        Run an action
        <kbd>{paletteKeyLabel(globalThis.navigator?.platform ?? "")}</kbd>
      </button>
      {navGroups(setupDone).map((group) => (
        <div key={group.title} className={`nav-group nav-${group.tint}`}>
          <h2 className="nav-heading" id={`nav-${group.tint}`}>
            {group.title}
          </h2>
          <ul aria-labelledby={`nav-${group.tint}`}>
            {group.screens.map((id) => (
              <li key={id}>
                <NavItem id={id} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function NavItem({ id }: { id: Screen }) {
  const app = useApp();
  const screen = useUi((ui) => ui.screen);
  const open = useAppState((state) => state.engagement !== null);
  const locked = !open && NEEDS_ENGAGEMENT.has(id);
  const button = (
    <button
      type="button"
      className="nav-item"
      aria-current={screen === id ? "page" : undefined}
      aria-disabled={locked}
      onClick={() => (locked ? undefined : app.go(id))}
    >
      <Icon name={SCREEN_ICONS[id]} className="nav-icon" />
      {SCREEN_LABELS[id]}
      {locked && <span className="visually-hidden"> (unlock an engagement first)</span>}
    </button>
  );
  return locked ? <Tooltip text="Unlock an engagement first">{button}</Tooltip> : button;
}
