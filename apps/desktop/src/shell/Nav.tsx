import appIcon from "#src/assets/app-icon-64.png";
import { useApp, useAppState, useUi } from "#src/shell/context.ts";
import { NEEDS_ENGAGEMENT, SCREEN_LABELS } from "#src/shell/labels.ts";
import { SCREENS } from "#src/state/controller.ts";

/** The left navigation: every screen; those that need an engagement say so while none is open. */
export function Nav() {
  const app = useApp();
  const screen = useUi((ui) => ui.screen);
  const open = useAppState((state) => state.engagement !== null);
  return (
    <nav className="nav" aria-label="Screens">
      <p className="nav-brand">
        <img src={appIcon} alt="" width={24} height={24} /> Assessor Agent
      </p>
      <ul>
        {SCREENS.map((id) => {
          const locked = !open && NEEDS_ENGAGEMENT.has(id);
          return (
            <li key={id}>
              <button
                type="button"
                className="nav-item"
                aria-current={screen === id ? "page" : undefined}
                aria-disabled={locked}
                title={locked ? "Unlock an engagement first" : undefined}
                onClick={() => (locked ? undefined : app.go(id))}
              >
                {SCREEN_LABELS[id]}
                {locked && <span className="visually-hidden"> (unlock an engagement first)</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
