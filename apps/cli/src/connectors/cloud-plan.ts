import { type AaErrorCode, type IngestFailure, ok, type Result } from "@aa/core";
import type { LeftOut } from "@aa/ingest";
import type { CloudConnector, CloudRead, CloudReader, CloudScope, TimeRange } from "@aa/llm";
import type { CollectionPlan } from "#src/connectors/collect.ts";

/**
 * What an import leaves unread that an assessor could take it to cover, said where they choose what
 * to read and in its record.
 */
export const NOT_READ: Readonly<Record<CloudConnector, string>> = {
  vercel:
    "Not read: build logs, the addresses and browsers of visitors, and the values of environment variables.",
  aws: "Not read: other Regions, and what is in the log groups. AWS logs changes to IAM users and roles in us-east-1.",
  "google-cloud": "Not read: the messages of application logs, and machines' metadata.",
  azure:
    "Not read: Microsoft Entra ID (users, conditional access, sign-in logs), and what is in the log workspaces.",
};

/** What was chosen from one cloud account. */
export interface CloudChoice {
  readonly connector: CloudConnector;
  readonly name: string;
  readonly account: string;
  readonly scope: CloudScope;
  readonly reads: readonly CloudRead[];
  /** What the logs are asked for; its end is when the collection began. */
  readonly range: TimeRange;
}

/** Failures that may be one service's alone, and why its document is then left out. */
const ABOUT_ONE_SERVICE: ReadonlyMap<AaErrorCode, IngestFailure> = new Map([
  ["INTERNAL_CONNECTOR_FAILED", "unreadable"],
  ["INTERNAL_CONNECTOR_LIMITED", "rate_limited"],
]);

/**
 * Reads one document, or says why it alone is left out: the key may not read it, or the provider
 * could not answer for it. When the provider answers nothing at all, the run ends.
 */
async function readCloud(
  reader: CloudReader,
  { scope, range }: CloudChoice,
  read: CloudRead,
  onCut: () => void,
  onLeftOut: (why: string) => void,
): Promise<Result<Uint8Array | LeftOut>> {
  const document = await reader.document(read, scope, range);
  if (document.ok) {
    if (document.value.cut) onCut();
    return ok(document.value.bytes);
  }
  const { code, message } = document.error;
  const leftOut = (failure: IngestFailure): Result<LeftOut> => {
    // Our own fixed words, with the provider's name and status and nothing it sent.
    onLeftOut(message);
    return ok({ leftOut: failure });
  };
  if (code === "USER_ACCESS_REFUSED" || code === "USER_NOT_FOUND") return leftOut("no_access");
  if (code === "SECURITY_LIMIT_EXCEEDED") return leftOut("input_too_large");
  const left = ABOUT_ONE_SERVICE.get(code);
  if (left === undefined) return document;
  const reached = await reader.account();
  return reached.ok ? leftOut(left) : reached;
}

/** What an import of `choice` collects: one text document for each thing listed. */
export function cloudPlan(reader: CloudReader, choice: CloudChoice): CollectionPlan {
  const { connector, name, account, scope, reads, range } = choice;
  const version = range.to.toString();
  return {
    connector,
    source: scope.source,
    version,
    suppliedBy: `${name} ${scope.source} at ${version}`,
    about:
      "Each document lists settings or log entries as the provider gave them, with only the fields it names. Nothing was changed at the provider.",
    facts: [
      `Read as: ${account}`,
      `Read at: ${version}`,
      ...(reads.some(({ ranged }) => ranged)
        ? [`Logs asked for: ${range.from} to ${range.to}; each log says the range it covers`]
        : []),
      NOT_READ[connector],
    ],
    documents: reads.map((read) => {
      let cut = false;
      let why: string | undefined;
      return {
        path: read.path,
        note: () => {
          const more = cut ? "; cut off, the provider has more" : "";
          return `${read.title}${more}${why === undefined ? "" : `; left out: ${why}`}`;
        },
        read: () =>
          readCloud(
            reader,
            choice,
            read,
            () => {
              cut = true;
            },
            (left) => {
              why = left;
            },
          ),
      };
    }),
  };
}
