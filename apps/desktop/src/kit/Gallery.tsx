import type { FieldSpec, GuiActionSpec, GuiPrompt } from "@aa/core";
import { CitationChip } from "#src/kit/Citation.tsx";
import { DataTable } from "#src/kit/DataTable.tsx";
import { DropZone } from "#src/kit/DropZone.tsx";
import { EmptyState, ErrorBanner, OutputBlock, Toasts } from "#src/kit/Feedback.tsx";
import { GeneratedForm } from "#src/kit/Form.tsx";
import { GalleryLook } from "#src/kit/GalleryLook.tsx";
import { paletteMatches } from "#src/kit/Palette.tsx";
import { PromptDialog } from "#src/kit/PromptDialog.tsx";
import { WorkPanel } from "#src/kit/WorkPanel.tsx";

/**
 * The component kit's fixture page (P14-T4): every component with synthetic data, so each can be
 * looked at in every theme and checked for labels and contrast. Shown from System, and rendered
 * by the kit's tests. No engagement data: every value here is made up.
 */

/** One of every field kind the actions use: text, select, toggle, a date, ISM ids and a path. */
export const SAMPLE_FIELDS: readonly FieldSpec[] = [
  { kind: "text", name: "question", label: "Request", required: true, hint: "in your words" },
  { kind: "text", name: "controls", label: "Controls", placeholder: "ISM-1234, ISM-1690" },
  { kind: "text", name: "due", label: "Due", placeholder: "today", hint: "YYYY-MM-DD" },
  { kind: "text", name: "limit", label: "Hits to show", initial: "10", hint: "1 to 50" },
  { kind: "text", name: "path", label: "Folder or file", hint: "originals are only read" },
  {
    kind: "select",
    name: "label",
    label: "Classification of this evidence",
    choices: [
      { value: "", label: "The engagement's classification" },
      { value: "NC", label: "NC" },
      { value: "OS", label: "OS" },
    ],
  },
  { kind: "toggle", name: "hidden", label: "Include hidden files and folders" },
];

const SAMPLE_PROMPTS: readonly GuiPrompt[] = [
  {
    promptId: 1,
    kind: "password",
    title: "Passphrase",
    message: "It protects the engagement's keys.",
  },
  {
    promptId: 2,
    kind: "confirm",
    title: "Delete memory item 7? The delete is audited",
    danger: true,
  },
  {
    promptId: 3,
    kind: "select",
    title: "ISM release to pin",
    choices: [
      { value: "2000.06", label: "2000.06 (newest)" },
      { value: "2000.01", label: "2000.01" },
    ],
  },
];

const SAMPLE_ACTION: GuiActionSpec = {
  id: "ingest",
  title: "Ingest evidence",
  group: "Evidence",
  slash: "ingest",
  fields: [],
  engagement: true,
  cancellable: true,
};

interface Row {
  readonly id: string;
  readonly name: string;
  readonly size: number;
}
const ROWS: readonly Row[] = Array.from({ length: 1_200 }, (_, i) => ({
  id: `row-${i}`,
  name: `synthetic-file-${String(i).padStart(4, "0")}.md`,
  size: (i * 37) % 9_000,
}));

const noop = () => undefined;
const noPick = async () => [] as string[];
const noBrowse = async () => null;

export function Gallery() {
  return (
    <div className="gallery">
      <GalleryLook />
      <section aria-label="Generated form">
        <h2>Generated form</h2>
        <GeneratedForm fields={SAMPLE_FIELDS} submitLabel="Run" onSubmit={noop} browse={noBrowse} />
      </section>
      <section aria-label="Work panel">
        <h2>Work panel</h2>
        <WorkPanel
          now={10_000}
          onStop={noop}
          work={{
            title: "Ingest evidence",
            cancellable: true,
            startedAt: 0,
            stopping: false,
            progress: { done: 3, total: 12 },
            stages: [
              { label: "Walking the folder", startedAt: 0, endedAt: 1_000 },
              { label: "Parsing in the sandbox", startedAt: 1_000 },
            ],
          }}
        />
      </section>
      <section aria-label="Data table">
        <h2>Data table</h2>
        <DataTable
          label="Synthetic rows"
          rows={ROWS}
          rowKey={(row) => row.id}
          onOpen={noop}
          columns={[
            { key: "name", label: "Name", value: (row) => row.name },
            { key: "size", label: "Size", value: (row) => row.size },
          ]}
          height={200}
        />
      </section>
      <section aria-label="Drop zone">
        <h2>Drop zone</h2>
        <DropZone label="Add evidence" onPaths={noop} pick={noPick} disabled />
      </section>
      <section aria-label="Citation chip">
        <h2>Citation chip</h2>
        <CitationChip
          quote="Access is granted on need."
          file="policies/access.md"
          location="lines 9 to 9"
        />
      </section>
      <section aria-label="Feedback">
        <h2>Errors, empty states and notices</h2>
        <ErrorBanner
          error={{
            code: "USER_INVALID_ARGUMENT",
            exitCode: 1,
            message: "Due: a date as YYYY-MM-DD",
          }}
        />
        <ErrorBanner
          error={{
            code: "SECURITY_HOSTED_PROVIDER_REFUSED",
            exitCode: 2,
            message: "Hosted providers are refused",
          }}
        />
        <ErrorBanner
          error={{ code: "INTERNAL_IO", exitCode: 3, message: "The store could not be read" }}
          onReport={noop}
        />
        <EmptyState title="No evidence yet">Add files or folders to start.</EmptyState>
        <OutputBlock
          entry={{
            id: 1,
            title: "Model defaults",
            text: "tier  model\nsmall qwen3:4b",
            tone: "plain",
            at: 0,
          }}
        />
        <Toasts
          entries={[{ id: 2, text: "Locked: the keys are out of memory.", tone: "warning", at: 0 }]}
          onDismiss={() => undefined}
        />
      </section>
      <section aria-label="Palette matches">
        <h2>Palette</h2>
        <ul>
          {paletteMatches([SAMPLE_ACTION], "ing", true).map((action) => (
            <li key={action.id}>{action.title}</li>
          ))}
        </ul>
      </section>
      <section aria-label="Prompts">
        <h2>Prompts</h2>
        {SAMPLE_PROMPTS.map((prompt) => (
          <PromptDialog key={prompt.promptId} prompt={prompt} onAnswer={noop} />
        ))}
      </section>
    </div>
  );
}
