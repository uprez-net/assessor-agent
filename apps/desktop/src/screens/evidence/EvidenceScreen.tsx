import type { EvidenceLibraryItem, GuiEventOf } from "@aa/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { eventOf } from "#src/engine/client.ts";
import { ErrorBanner } from "#src/kit/Feedback.tsx";
import { WorkPanel } from "#src/kit/WorkPanel.tsx";
import { ActionPanel } from "#src/screens/ActionPanel.tsx";
import { ChunkDialog } from "#src/screens/evidence/ChunkDialog.tsx";
import { ImportPanel } from "#src/screens/evidence/ImportPanel.tsx";
import { IngestPanel } from "#src/screens/evidence/IngestPanel.tsx";
import { Library } from "#src/screens/evidence/Library.tsx";
import { addedIds } from "#src/screens/evidence/library.ts";
import { useApp, useAppState } from "#src/shell/context.ts";

/** The work this screen starts, and so shows in full. */
const OWN_JOBS: ReadonlySet<string> = new Set(["ingest", "import", "connections", "index-rebuild"]);

/**
 * Evidence (P14-T8): import from a connected service, add
 * evidence by drop or picker, follow the ingest's stages with Stop, read
 * its report, browse the library of everything stored (new items marked), and rebuild the search
 * index. The library is read through `evidence.list`; names are decrypted only in the engine.
 */
export function EvidenceScreen() {
  const app = useApp();
  const work = useAppState((state) => state.jobs.find(({ job }) => OWN_JOBS.has(job.turn ?? "")));
  const [items, setItems] = useState<readonly EvidenceLibraryItem[]>([]);
  const listed = useRef<readonly EvidenceLibraryItem[] | null>(null);
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  const [detail, setDetail] = useState<GuiEventOf<"evidenceDetail"> | null>(null);
  const [errors, setErrors] = useState<readonly GuiEventOf<"error">[]>([]);
  const [now, setNow] = useState(Date.now());
  const newest = useRef(0);
  const load = useCallback(async () => {
    newest.current += 1;
    const mine = newest.current;
    const reply = await app.request({ request: "evidence.list" });
    // Work that starts or ends asks again: only the newest answer is the library as it is now.
    if (mine !== newest.current) return;
    setErrors(reply.errors);
    const found = eventOf(reply, "evidence");
    if (found === undefined) return;
    const before = listed.current;
    listed.current = found.items;
    setItems(found.items);
    if (before !== null) setAdded((ids) => new Set([...ids, ...addedIds(before, found.items)]));
  }, [app]);
  const workId = work?.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again as work starts and ends, whoever started it
  useEffect(() => {
    void load();
  }, [load, workId]);
  useEffect(
    () => () => {
      newest.current += 1;
    },
    [],
  );
  useEffect(() => {
    if (work === undefined) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [work]);
  const open = async (item: EvidenceLibraryItem) => {
    const reply = await app.request({ request: "evidence.detail", fileId: item.id });
    setErrors(reply.errors);
    setDetail(eventOf(reply, "evidenceDetail") ?? null);
  };
  return (
    <>
      {work !== undefined && <WorkPanel work={work} now={now} onStop={() => app.stop(work.id)} />}
      <ImportPanel />
      <IngestPanel />
      <section className="panel" aria-label="Evidence library">
        <h2 className="panel-title">Evidence library</h2>
        {errors.map((error) => (
          <ErrorBanner key={`${error.code}:${error.message}`} error={error} />
        ))}
        <Library items={items} added={added} onOpen={(item) => void open(item)} />
      </section>
      <ActionPanel
        actionId="index-rebuild"
        submitLabel="Rebuild search index"
        intro="Embeds every chunk again with the embeddings model in force. Use it after changing that model."
        confirm="Every chunk is embedded again with the embeddings model in force. It can take a while; Stop keeps what is done, and the next search embeds the rest."
      />
      {detail !== null && <ChunkDialog detail={detail} onClose={() => setDetail(null)} />}
    </>
  );
}
