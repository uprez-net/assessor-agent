import { err, ok, type Result } from "@aa/core";
import { NOT_LISTED } from "#src/connectors/calls.ts";
import { BAD_KEY, type GoogleKey, googleKeyOf } from "#src/connectors/cloud/credentials.ts";
import { type Ask, asker, cloudDocument, listAll } from "#src/connectors/cloud/engine.ts";
import { textAt } from "#src/connectors/cloud/fields.ts";
import { token } from "#src/connectors/cloud/paging.ts";
import { serviceOfCall } from "#src/connectors/cloud/services.ts";
import { withToken } from "#src/connectors/cloud/token.ts";
import type { CloudReader, CloudReaderOptions } from "#src/connectors/cloud/types.ts";
import { GOOGLE_READS } from "#src/connectors/google-cloud/reads.ts";
import {
  GOOGLE_SERVICES,
  GOOGLE_SIGN_IN,
  type GoogleServiceName,
  googleTable,
} from "#src/connectors/google-cloud/table.ts";
import type { Authorise } from "#src/connectors/request.ts";

const SERVICE_OF = serviceOfCall<GoogleServiceName>(GOOGLE_SERVICES);
const TOKEN_SECONDS = 3600;
const encoder = new TextEncoder();
const base64url = (bytes: Uint8Array) =>
  bytes.toBase64({ alphabet: "base64url", omitPadding: true });
const part = (value: object) => base64url(encoder.encode(JSON.stringify(value)));

/** Exchanges a statement signed with the service account's key for a token of one `scope`. */
async function issueToken(
  key: GoogleKey,
  scope: string,
  { signing, now, signal }: CloudReaderOptions,
): Promise<Result<unknown>> {
  const iat = Math.floor(now().epochMilliseconds / 1000);
  const header = part({ alg: "RS256", typ: "JWT", kid: key.private_key_id });
  const claims = part({
    iss: key.client_email,
    scope,
    aud: `${GOOGLE_SIGN_IN.origin}${GOOGLE_SIGN_IN.calls.token.path}`,
    iat,
    exp: iat + TOKEN_SECONDS,
  });
  const pkcs8 = Uint8Array.fromBase64(key.private_key);
  const signature = await signing.rs256(pkcs8, encoder.encode(`${header}.${claims}`));
  if (!signature.ok) return signature;
  const assertion = `${header}.${claims}.${base64url(signature.value)}`;
  return asker(GOOGLE_SIGN_IN, { signal })("token", { assertion });
}

/** Reads one or more Google Cloud projects, as a service account. */
export function googleReader(options: CloudReaderOptions): CloudReader {
  const key = googleKeyOf(options.key.reveal());
  const signIns = new Map<string, Authorise>();
  const ask: Ask = async (call, values) => {
    const service = SERVICE_OF.get(call);
    if (key === undefined || service === undefined) {
      return err(key === undefined ? BAD_KEY : NOT_LISTED);
    }
    const { scope } = GOOGLE_SERVICES[service];
    const authorise =
      signIns.get(scope) ?? withToken(() => issueToken(key, scope, options), options.now);
    signIns.set(scope, authorise);
    return asker(googleTable(service), { authorise, signal: options.signal })(call, values);
  };
  return {
    reads: GOOGLE_READS,
    async account() {
      if (key === undefined) return err(BAD_KEY);
      const { scope } = GOOGLE_SERVICES.cloudresourcemanager;
      const signedIn = await issueToken(key, scope, options);
      return signedIn.ok ? ok(key.client_email) : signedIn;
    },
    async scopes() {
      const projects = await listAll(ask, {
        call: "projects.search",
        list: "projects",
        next: token("nextPageToken", "pageToken"),
      });
      if (!projects.ok) return projects;
      const { items, cut } = projects.value;
      const scopes = items.flatMap((item) => {
        const project = textAt(item, "projectId");
        if (project === undefined) return [];
        const name = textAt(item, "displayName") ?? project;
        const label = name === project ? project : `${name} (${project})`;
        return [{ label, source: `google-cloud/${project}`, values: { project } }];
      });
      return ok({ scopes, cut });
    },
    document: (read, { values, source }, range) =>
      cloudDocument(ask, read, { ...range, scope: values }, { provider: "Google Cloud", source }),
  };
}
