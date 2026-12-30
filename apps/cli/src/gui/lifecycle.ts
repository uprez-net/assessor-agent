import { aaError, type GuiUnlockMethod } from "@aa/core";
import { partialNotice } from "#src/connectors/partial.ts";
import { parsePublicKey } from "#src/engagement/pin.ts";
import type { UnlockWith } from "#src/engagement/session.ts";
import { RECOVERY_PROMPT } from "#src/engagement/wizard.ts";
import { type Handler, on } from "#src/gui/session.ts";
import { createWith, destroyWith, type Unlocked, unlockInto } from "#src/tui/lifecycle.ts";

const UNLOCK_WITH: Readonly<Record<GuiUnlockMethod, UnlockWith>> = {
  keychain: "any",
  passphrase: "passphrase",
  recovery: "recovery",
};

export const NOT_CONFIRMED = aaError(
  "USER_INVALID_ARGUMENT",
  "Not destroyed: the name or id typed did not match",
);

/**
 * `unlock`: as `aa unlock` does (the keychain, else the passphrase; or the passphrase or recovery
 * code the app sent once), then the engagement held open behind the idle lock. Another engagement
 * open is locked first, as a switch. Both are part of the unlock's work, so a lock or a shutdown
 * asked for meanwhile comes after it and locks what it opened.
 */
const unlock = on<"unlock">(async (request, context) => {
  const { session, deps } = context;
  deps.prompter.hold(request.method === "recovery" ? "recovery" : "passphrase", request.secret);
  const hold = ({ opened, name }: Unlocked) => {
    session.enter(opened, name);
    context.names.set(opened.manifest.id, name);
    context.options.emit({
      event: "unlocked",
      requestId: context.id,
      engagementId: opened.manifest.id,
      name,
      via: opened.via,
    });
    if (opened.keychainError !== null) {
      context.options.emit({
        event: "notice",
        text: `The OS keychain did not unlock it: ${opened.keychainError.message}`,
        tone: "warning",
      });
    }
    const partial = partialNotice(opened.log);
    if (partial !== null) context.options.emit({ event: "notice", text: partial, tone: "warning" });
    context.emitActions();
    context.emitHeader();
  };
  const unlocked = await unlockInto(
    context.runner,
    context.options.dataRoot,
    request.engagementId,
    UNLOCK_WITH[request.method],
    deps,
    {
      before: async () => {
        if (session.opened() !== null) await context.lock("switch");
      },
      hold,
    },
  );
  if (!unlocked.ok) context.fail(unlocked.error);
});

/** `lock`: once the work in hand ends, audited, the keys dropped; `switching` tells the app why. */
const lock = on<"lock">(async (request, context) => {
  context.lockLater(request.switching === true ? "switch" : "user");
});

/**
 * `createEngagement`: the `aa init` wizard with every option the app's wizard set, so the
 * engagement, its manifest and its audit records are made by `aa init`'s own code. The passphrase
 * (and an API key for the keychain) came in the request; anything the options left open is asked
 * through prompts, as the wizard asks at a terminal.
 */
const create = on<"createEngagement">(async (request, context) => {
  const { prompter } = context.deps;
  prompter.hold("passphrase", request.passphrase);
  prompter.hold("apiKey", request.apiKey);
  prompter.answer(RECOVERY_PROMPT, request.options.recovery);
  const { options } = request;
  await createWith(
    context.target("init"),
    context.runner,
    context.options.dataRoot,
    { ...options, recovery: options.recovery },
    context.deps,
  );
});

/**
 * `destroyEngagement`: the engagement's name or id typed back (a name only for one unlocked this
 * session), then `aa destroy`'s own code with the passphrase or recovery code the app sent: the
 * signed record kept, the keys and files erased. An open engagement is locked first. A destroy an
 * earlier run left unfinished is finished, checked against the public key given where no
 * keychain pins one.
 */
const destroy = on<"destroyEngagement">(async (request, context) => {
  const id = request.engagementId;
  const typed = request.typed.trim();
  if (typed !== id && (typed === "" || context.names.get(id) !== typed)) {
    return context.fail(NOT_CONFIRMED);
  }
  const publicKey = parsePublicKey(request.publicKey);
  if (!publicKey.ok) return context.fail(publicKey.error);
  if (context.session.opened()?.manifest.id === id) await context.lock("destroy");
  context.deps.prompter.hold(request.recovery ? "recovery" : "passphrase", request.secret);
  const how = { recovery: request.recovery, publicKey: publicKey.value };
  const done = await destroyWith(
    context.target("destroy"),
    context.runner,
    context.options.dataRoot,
    id,
    how,
    context.deps,
  );
  if (done) context.names.delete(id);
});

export const engagementHandlers: Readonly<
  Record<"unlock" | "lock" | "createEngagement" | "destroyEngagement", Handler>
> = {
  unlock,
  lock,
  createEngagement: create,
  destroyEngagement: destroy,
};
