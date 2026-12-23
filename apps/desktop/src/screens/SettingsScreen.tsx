import type { GuiEventOf } from "@aa/core";
import { IdleMinutes } from "@aa/core";
import { useId, useState } from "react";
import { openDialog } from "#src/engine/transport.ts";
import { ErrorBanner } from "#src/kit/Feedback.tsx";
import { Icon } from "#src/kit/icons.tsx";
import { ActionScreen } from "#src/screens/ActionScreen.tsx";
import { useApp, useAppState, useSettings } from "#src/shell/context.ts";
import { type Settings, TextSize, Theme } from "#src/state/settings.ts";

const THEME_WORDS: Readonly<Record<Theme, string>> = {
  system: "Follow the system",
  light: "Light",
  dark: "Dark",
  contrast: "High contrast",
};

/** Appearance, the idle lock and the data folder: the app's own settings, none about a client. */
function AppSettings() {
  const app = useApp();
  const settings = useSettings((s) => s);
  const id = useId();
  const [minutes, setMinutes] = useState(String(settings.idleMinutes));
  const set = (change: Partial<Settings>) => app.updateSettings(change);
  const parsed = IdleMinutes.safeParse(Number(minutes));
  return (
    <section className="panel" aria-labelledby={`${id}-app`}>
      <h2 id={`${id}-app`} className="panel-title">
        This app
      </h2>
      <div className="form settings">
        <div className="field">
          <label htmlFor={`${id}-theme`} className="field-label">
            Theme
          </label>
          <select
            id={`${id}-theme`}
            className="setting-control"
            value={settings.theme}
            onChange={(e) => set({ theme: Theme.parse(e.target.value) })}
          >
            {Theme.options.map((theme) => (
              <option key={theme} value={theme}>
                {THEME_WORDS[theme]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${id}-size`} className="field-label">
            Text size
          </label>
          <select
            id={`${id}-size`}
            className="setting-control"
            value={settings.textSize}
            onChange={(e) => set({ textSize: TextSize.parse(e.target.value) })}
          >
            {TextSize.options.map((size) => (
              <option key={size} value={size}>
                {size.charAt(0).toUpperCase() + size.slice(1)}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${id}-idle`} className="field-label">
            Lock after this many minutes without input
          </label>
          <div className="field-row setting-control">
            <input
              id={`${id}-idle`}
              inputMode="numeric"
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
            />
            <button
              type="button"
              className="button button-quiet"
              disabled={!parsed.success}
              onClick={() => parsed.success && set({ idleMinutes: parsed.data })}
            >
              Save
            </button>
          </div>
          <span className="field-hint">
            1 to 1,440; 15 by default. Running work finishes first, then every view is cleared.
          </span>
          {!parsed.success && <span className="field-problem">A whole number from 1 to 1,440</span>}
        </div>
        <div className="field">
          <span className="field-label">Data folder</span>
          <code>{settings.dataDir === "" ? "The default folder" : settings.dataDir}</code>
          <span className="field-hint">
            Engagements live in this folder: another folder shows other engagements. Changing it
            locks the open engagement.
          </span>
          <div className="form-actions setting-control">
            <button
              type="button"
              className="button button-quiet"
              onClick={async () => {
                const [dir] = await openDialog({
                  title: "Choose the data folder",
                  directory: true,
                });
                if (dir !== undefined) void app.changeDataDir(dir);
              }}
            >
              Change…
            </button>
            {settings.dataDir !== "" && (
              <button
                type="button"
                className="button button-quiet"
                onClick={() => void app.changeDataDir("")}
              >
                Use the default
              </button>
            )}
          </div>
        </div>
        <div className="field">
          <span className="field-label">First-run setup</span>
          <span className="field-hint">Checks the model server, the models and this computer.</span>
          <button
            type="button"
            className="button button-quiet setting-control"
            onClick={() => app.go("setup")}
          >
            <Icon name="setup" />
            Run setup again
          </button>
        </div>
      </div>
    </section>
  );
}

/** The assessor's name, recorded with each review decision; kept for this session only. */
function AssessorName() {
  const app = useApp();
  const id = useId();
  const [name, setName] = useState("");
  const [saved, setSaved] = useState(false);
  const [errors, setErrors] = useState<readonly GuiEventOf<"error">[]>([]);
  return (
    <section className="panel" aria-labelledby={`${id}-name`}>
      <h2 id={`${id}-name`} className="panel-title">
        Your name
      </h2>
      <p className="panel-intro">
        Recorded with each review decision. It is kept for this session only, never on disk by the
        app.
      </p>
      <form
        className="field-row"
        onSubmit={async (event) => {
          event.preventDefault();
          const reply = await app.request({ request: "setAssessor", name });
          setErrors(reply.errors);
          setSaved(reply.errors.length === 0);
        }}
      >
        <label htmlFor={`${id}-input`} className="visually-hidden">
          Your name
        </label>
        <input
          id={`${id}-input`}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setSaved(false);
          }}
        />
        <button type="submit" className="button button-quiet" disabled={name.trim() === ""}>
          {saved ? "Saved" : "Save"}
        </button>
      </form>
      {errors.map((error) => (
        <ErrorBanner key={error.code} error={error} />
      ))}
    </section>
  );
}

/**
 * Settings (P14-T13): this app's own settings (theme, text size, idle lock, data folder), your
 * name, the engagement's rule settings (`aa rules show` and `aa rules set`, each file setting with
 * Browse), and links to Models and Scope. Only values that say nothing about a client are stored.
 */
export function SettingsScreen() {
  const app = useApp();
  const open = useAppState((state) => state.engagement !== null);
  return (
    <>
      <AppSettings />
      <AssessorName />
      {open && (
        <section className="panel" aria-label="Rule settings">
          <ActionScreen
            label="Rule settings"
            choices={[
              {
                id: "rules-show",
                label: "Rule settings",
                autoRun: true,
                intro: "Which rule settings this engagement has.",
              },
              {
                id: "rules-set",
                label: "Change rule settings",
                intro:
                  "Each file is JSON or TOML, checked as aa rules set checks it; a bad file shows the error and its line. The change is audited.",
              },
            ]}
          />
        </section>
      )}
      <div className="form-actions">
        <button type="button" className="button button-quiet" onClick={() => app.go("models")}>
          <Icon name="models" />
          Models and API keys
        </button>
        <button type="button" className="button button-quiet" onClick={() => app.go("analysis")}>
          <Icon name="search" />
          Scope
        </button>
      </div>
    </>
  );
}
