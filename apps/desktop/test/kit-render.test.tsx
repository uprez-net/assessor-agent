import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { GeneratedForm } from "#src/kit/Form.tsx";
import { Gallery, SAMPLE_FIELDS } from "#src/kit/Gallery.tsx";
import { PromptDialog } from "#src/kit/PromptDialog.tsx";

const noop = () => undefined;

/** The kit's components drawn to markup: labels, roles and words, never colour alone (P14-T4). */
describe("the component kit's markup", () => {
  const gallery = renderToStaticMarkup(<Gallery />);

  test("the gallery draws every component", () => {
    for (const heading of [
      "Generated form",
      "Work panel",
      "Data table",
      "Drop zone",
      "Citation chip",
      "Palette matches",
      "Prompts",
    ])
      expect(gallery).toContain(`aria-label="${heading}"`);
  });

  test("every form control has a label tied to it", () => {
    const html = renderToStaticMarkup(
      <GeneratedForm fields={SAMPLE_FIELDS} submitLabel="Run" onSubmit={noop} />,
    );
    const ids = [...html.matchAll(/<(?:input|select)[^>]* id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThanOrEqual(SAMPLE_FIELDS.length);
    for (const id of ids) expect(html).toContain(`for="${id}"`);
    expect(html).toContain("Browse");
    expect(html).toContain('required=""');
  });

  test("errors and states are said in words: headings, New: marks, stage states", () => {
    expect(gallery).toContain("Check this and try again");
    expect(gallery).toContain("Refused for security");
    expect(gallery).toContain("Something went wrong");
    expect(gallery).toContain("in progress");
    expect(gallery).toContain("Stop");
  });

  test("the table draws a screenful of 1,200 rows, not all of them", () => {
    const drawn = gallery.match(/synthetic-file-\d{4}\.md/g) ?? [];
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.length).toBeLessThan(60);
    expect(gallery).toContain('aria-rowcount="1201"');
  });

  test("a password prompt masks its input, and a danger confirm names the act on its button", () => {
    const password = renderToStaticMarkup(
      <PromptDialog
        prompt={{ promptId: 1, kind: "password", title: "Passphrase" }}
        onAnswer={noop}
      />,
    );
    expect(password).toContain('type="password"');
    const danger = renderToStaticMarkup(
      <PromptDialog
        prompt={{
          promptId: 2,
          kind: "confirm",
          title: "Delete memory item 7? It is audited",
          danger: true,
        }}
        onAnswer={noop}
      />,
    );
    expect(danger).toContain("Warning: ");
    expect(danger).toContain(">Delete memory item 7</button>");
  });
});
