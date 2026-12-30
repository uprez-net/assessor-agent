import type { AaErrorCode, GuiEventOf } from "@aa/core";

/**
 * The one mapping from the sidecar's errors to what the app shows (P14-T15). A user error (exit
 * code 1) is an inline message to fix; a security refusal (2) is its own banner that names the
 * rule; an internal error (3) offers an issue report. Only the error's fixed message is shown,
 * never a stack trace or client text: the sidecar sends nothing else.
 */

export type ErrorKind = "user" | "security" | "internal";

export interface ErrorView {
  readonly kind: ErrorKind;
  /** The banner's heading, in words (never colour alone). */
  readonly heading: string;
  /** The CLI's own message and code, as `aa` prints them on stderr. */
  readonly message: string;
  /** What the assessor can do next. */
  readonly next: string;
  /** True when the screen offers "Prepare an issue report". */
  readonly report: boolean;
}

const KIND_OF_EXIT: Readonly<Record<1 | 2 | 3, ErrorKind>> = {
  1: "user",
  2: "security",
  3: "internal",
};

/** The rule a security refusal enforces, by code, in plain words. */
const SECURITY_RULES: Partial<Record<AaErrorCode, string>> = {
  SECURITY_HOSTED_PROVIDER_REFUSED:
    "Hosted model providers are only for engagements classified NC. OFFICIAL: Sensitive and security-classified information must not go to a public AI service (Amendment A1).",
  SECURITY_ENDPOINT_NOT_ALLOWED:
    "Evidence goes only to the model server this engagement allows. Plain http is allowed only to this machine, or to the LAN when you choose it at creation.",
  SECURITY_TAMPER_DETECTED:
    "Something in the engagement's files changed outside Assessor Agent. Nothing more is done with it until it is checked.",
  SECURITY_DECRYPT_FAILED: "The secret given does not open this engagement.",
  SECURITY_LIMIT_EXCEEDED: "A file passed a safety limit (size, entries or ratio) and was refused.",
  SECURITY_UPDATE_REFUSED:
    "Only a release signed with the project's own key is installed. The download was deleted and nothing was changed.",
  SECURITY_CONNECTOR_REFUSED:
    "A connector only reads, and only from its provider's own address. Anything else is refused before it is sent.",
  SECURITY_REFUSED: "Assessor Agent refused this to keep the engagement's data safe.",
};

/** What to do about an internal error that is not a fault to report first, by code. */
const INTERNAL_NEXT: Partial<Record<AaErrorCode, string>> = {
  INTERNAL_UPDATE_FAILED:
    "This version still works as before. Try again later, or get the new version from the project's release page.",
  INTERNAL_CONNECTOR_FAILED:
    "Check the connection and the provider's status page, then collect again.",
  INTERNAL_CONNECTOR_LIMITED: "Wait a few minutes, then collect again.",
};

const HEADINGS: Readonly<Record<ErrorKind, string>> = {
  user: "Check this and try again",
  security: "Refused for security",
  internal: "Something went wrong",
};

/** How an error event is shown. */
export function errorView(
  error: Pick<GuiEventOf<"error">, "code" | "exitCode" | "message">,
): ErrorView {
  const kind = KIND_OF_EXIT[error.exitCode];
  const message = `${error.message} (${error.code})`;
  if (kind === "security") {
    return {
      kind,
      heading: HEADINGS.security,
      message,
      next: SECURITY_RULES[error.code] ?? SECURITY_RULES.SECURITY_REFUSED ?? "",
      report: false,
    };
  }
  if (kind === "internal") {
    return {
      kind,
      heading: HEADINGS.internal,
      message,
      next:
        INTERNAL_NEXT[error.code] ??
        "Prepare an issue report from System: it holds no client data, and nothing is sent.",
      report: true,
    };
  }
  return {
    kind,
    heading: HEADINGS.user,
    message,
    next: "Change what is asked, then try again.",
    report: false,
  };
}
