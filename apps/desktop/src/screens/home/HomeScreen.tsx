import {
  type EngagementId,
  EngagementId as EngagementIdSchema,
  type GuiEngagementEntry,
  type GuiEventOf,
} from "@aa/core";
import { useEffect, useState } from "react";
import { type Reply, resultData } from "#src/engine/client.ts";
import { ErrorBanner } from "#src/kit/Feedback.tsx";
import { Icon } from "#src/kit/icons.tsx";
import { DestroyDialog, type DestroyForm } from "#src/screens/home/DestroyDialog.tsx";
import { EngagementList } from "#src/screens/home/EngagementList.tsx";
import { GetStarted } from "#src/screens/home/GetStarted.tsx";
import { NewEngagement } from "#src/screens/home/NewEngagement.tsx";
import {
  formFromSetup,
  initOptionsOf,
  type NewEngagementForm,
} from "#src/screens/home/new-engagement.ts";
import { OpenEngagement } from "#src/screens/home/OpenEngagement.tsx";
import { RecoveryCode } from "#src/screens/home/RecoveryCode.tsx";
import { RecoveryUnlock } from "#src/screens/home/RecoveryUnlock.tsx";
import { useApp, useAppState, useUi } from "#src/shell/context.ts";

type Open =
  | { readonly kind: "new"; readonly start?: NewEngagementForm }
  | { readonly kind: "recovery"; readonly id: EngagementId }
  | { readonly kind: "destroy"; readonly entry: GuiEngagementEntry }
  | { readonly kind: "code"; readonly id: EngagementId; readonly code: string }
  | null;

/** The created engagement's id and recovery code, from `aa init`'s result. */
export function createdOf(reply: Reply): { id: EngagementId; code: string | null } | null {
  const data = resultData(reply, "init") as
    | { engagementId?: unknown; recoveryCode?: unknown }
    | undefined;
  const id = EngagementIdSchema.safeParse(data?.engagementId);
  if (!id.success) return null;
  return {
    id: id.data,
    code: typeof data?.recoveryCode === "string" ? data.recoveryCode : null,
  };
}

/**
 * Home (P14-T6): the engagement open now, and every engagement in the data folder, newest first,
 * with Open (the OS keychain, else the passphrase is asked), Open with the recovery code, New
 * engagement and Destroy. Each runs `aa unlock`, `aa init` or `aa destroy`'s own code.
 */
export function HomeScreen() {
  const app = useApp();
  const items = useUi((ui) => ui.engagements);
  const launch = useUi((ui) => ui.launchEngagement);
  const wizardStart = useUi((ui) => ui.wizardStart);
  const openId = useAppState((state) => state.engagement?.id ?? null);
  const busy = useAppState((state) => state.work !== null);
  const [dialog, setDialog] = useState<Open>(null);
  const [selected, setSelected] = useState<GuiEngagementEntry | null>(null);
  const [errors, setErrors] = useState<readonly GuiEventOf<"error">[]>([]);
  const send = async (request: Parameters<typeof app.request>[0]): Promise<Reply> => {
    const reply = await app.request(request);
    setErrors(reply.errors);
    return reply;
  };
  const unlock = (id: EngagementId, secret?: string) =>
    send(
      secret === undefined
        ? { request: "unlock", engagementId: id, method: "keychain" }
        : { request: "unlock", engagementId: id, method: "recovery", secret },
    );
  useEffect(() => {
    if (launch === null || openId !== null) return;
    app.ui.set((ui) => ({ ...ui, launchEngagement: null }));
    const id = EngagementIdSchema.safeParse(launch);
    if (id.success) void unlock(id.data);
  });
  // Setup's "Create your first engagement" opens the wizard with its provider (#260).
  useEffect(() => {
    if (wizardStart === null) return;
    app.ui.set((ui) => ({ ...ui, wizardStart: null }));
    setDialog({ kind: "new", start: formFromSetup(wizardStart) });
  });
  const create = async (form: NewEngagementForm) => {
    setDialog(null);
    const reply = await send({
      request: "createEngagement",
      options: initOptionsOf(form),
      passphrase: form.passphrase,
    });
    await app.refreshEngagements();
    const created = createdOf(reply);
    app.forgetOutput("New engagement");
    if (created === null) return;
    if (created.code !== null) setDialog({ kind: "code", id: created.id, code: created.code });
    else await unlock(created.id);
  };
  const destroy = async (entry: GuiEngagementEntry, form: DestroyForm) => {
    setDialog(null);
    await send({
      request: "destroyEngagement",
      engagementId: entry.id,
      typed: form.typed,
      recovery: form.recovery,
      secret: form.secret,
      ...(form.publicKey.trim() !== "" && { publicKey: form.publicKey.trim() }),
    });
    await app.refreshEngagements();
  };
  return (
    <>
      {errors.map((error) => (
        <ErrorBanner
          key={`${error.code}:${error.message}`}
          error={error}
          onReport={() => app.go("system")}
        />
      ))}
      <OpenEngagement />
      {openId === null && <GetStarted busy={busy} onNew={() => setDialog({ kind: "new" })} />}
      <section className="panel" aria-label="Engagements">
        <div className="panel-head">
          <h2 className="panel-title">Engagements</h2>
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => setDialog({ kind: "new" })}
          >
            <Icon name="add" />
            New engagement
          </button>
        </div>
        <EngagementList
          items={items}
          openId={openId}
          onNew={() => setDialog({ kind: "new" })}
          onOpen={(entry) => {
            setSelected(entry);
            if (entry.readable) void unlock(entry.id);
          }}
        />
        {selected !== null && (
          <div className="form-actions">
            {selected.readable && (
              <>
                <button
                  type="button"
                  className="button"
                  disabled={busy}
                  onClick={() => void unlock(selected.id)}
                >
                  Open
                </button>
                <button
                  type="button"
                  className="button button-quiet"
                  disabled={busy}
                  onClick={() => setDialog({ kind: "recovery", id: selected.id })}
                >
                  Open with the recovery code
                </button>
              </>
            )}
            <button
              type="button"
              className="button button-quiet"
              disabled={busy}
              onClick={() => setDialog({ kind: "destroy", entry: selected })}
            >
              {selected.readable ? "Destroy…" : "Finish its destroy…"}
            </button>
          </div>
        )}
      </section>
      {dialog?.kind === "new" && (
        <NewEngagement
          busy={busy}
          start={dialog.start}
          onCreate={(f) => void create(f)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "recovery" && (
        <RecoveryUnlock
          busy={busy}
          onUnlock={(code) => {
            setDialog(null);
            void unlock(dialog.id, code);
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "destroy" && (
        <DestroyDialog
          engagementId={dialog.entry.id}
          unreadable={!dialog.entry.readable}
          busy={busy}
          onDestroy={(form) => void destroy(dialog.entry, form)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "code" && (
        <RecoveryCode
          code={dialog.code}
          onDone={() => {
            const { id } = dialog;
            setDialog(null);
            void unlock(id);
          }}
        />
      )}
    </>
  );
}
