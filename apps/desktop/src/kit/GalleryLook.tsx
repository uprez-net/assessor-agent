import { Badge } from "#src/kit/Badge.tsx";
import { Card } from "#src/kit/Card.tsx";
import { InfoButton, Tooltip } from "#src/kit/Help.tsx";
import { ICON_NAMES, Icon } from "#src/kit/icons.tsx";

/** Every colour token of the themes (app.css), drawn as a chip with its name (#259). */
export const PALETTE_TOKENS = [
  "primary",
  "primary-soft",
  "secondary",
  "ok",
  "ok-soft",
  "warning",
  "warning-soft",
  "danger",
  "danger-soft",
  "info",
  "info-soft",
  "mark",
  "mark-text",
  "tint-engagement",
  "tint-work",
  "tint-deliver",
  "tint-app",
  "surface",
  "surface-2",
  "text",
  "text-muted",
] as const;

/** The gallery's look sections: the palette, every icon, badges, cards and in-place help. */
export function GalleryLook() {
  return (
    <>
      <section aria-label="Colour palette">
        <h2>Colour palette</h2>
        <ul className="swatches">
          {PALETTE_TOKENS.map((token) => (
            <li key={token} className="swatch">
              <span className="swatch-chip" style={{ background: `var(--${token})` }} />
              {token}
            </li>
          ))}
        </ul>
      </section>
      <section aria-label="Icons">
        <h2>Icons</h2>
        <ul className="icon-grid">
          {ICON_NAMES.map((name) => (
            <li key={name} className="icon-cell">
              <Icon name={name} />
              {name}
            </li>
          ))}
        </ul>
      </section>
      <section aria-label="Badges and cards">
        <h2>Badges and cards</h2>
        <p>
          <Badge tone="ok" icon="success">
            Passed
          </Badge>{" "}
          <Badge tone="warning" icon="warning">
            Needs attention
          </Badge>{" "}
          <Badge tone="danger" icon="error">
            Failed
          </Badge>{" "}
          <Badge tone="primary" icon="lock">
            NC
          </Badge>
        </p>
        <div className="cards">
          <Card
            title="Chat model"
            icon="models"
            description="Answers questions and drafts proposals."
            actions={
              <button type="button" className="button button-quiet">
                <Icon name="edit" /> Change
              </button>
            }
          />
          <Card title="Hosted services" icon="hosted" tone="warning" description="NC only." />
        </div>
      </section>
      <section aria-label="Tooltips and help">
        <h2>Tooltips and help</h2>
        <Tooltip text="Lock the engagement now">
          <button type="button" className="button button-quiet" aria-label="Lock">
            <Icon name="lock" />
          </button>
        </Tooltip>{" "}
        <InfoButton topic="the search index" term="search-index">
          The index is rebuilt from the chunks already stored; nothing is read again.
        </InfoButton>
      </section>
    </>
  );
}
