import { ApiKey, aaError, type Connector, err, type Result } from "@aa/core";
import { z } from "zod";

/**
 * The keys of the cloud connectors, as an assessor is given them: what the provider's own page or
 * tool hands out, whole. Each is kept in one short form, so it fits a keychain entry and an HTTP
 * header, and only the parts that sign in are kept.
 */

/** Said of a stored key that no longer has its form. */
export const BAD_KEY = aaError(
  "USER_KEY_REFUSED",
  "The stored key does not have the form this provider's keys have",
);

const AccessKeyId = z.string().regex(/^A[KS]IA[A-Z0-9]{12,124}$/);
const Secret = z.string().regex(/^[\x21-\x7e]{16,4096}$/);
const AwsKey = z.object({
  accessKeyId: AccessKeyId,
  secretAccessKey: Secret,
  sessionToken: Secret.optional(),
});
export type AwsKey = z.infer<typeof AwsKey>;

const GoogleKey = z.object({
  client_email: z.string().regex(/^[\w.+-]{1,200}@[\w.-]{1,200}$/),
  private_key_id: z.string().regex(/^[\w-]{1,200}$/),
  /** The PKCS #8 key's base64, without the PEM's lines around it. */
  private_key: z
    .string()
    .transform((pem) => pem.replace(/-----[A-Z ]+-----|\s/g, ""))
    .pipe(z.base64()),
});
export type GoogleKey = z.infer<typeof GoogleKey>;

const AzureKey = z.object({
  tenant: z.guid(),
  appId: z.guid(),
  password: z.string().regex(/^[\x21-\x7e]{8,512}$/),
});
export type AzureKey = z.infer<typeof AzureKey>;

function json(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const Json = z.record(z.string(), z.unknown());
const objectIn = (text: string) => Json.safeParse(json(text)).data;

/** `ID:SECRET` or `ID:SECRET:SESSION`, or the JSON that the `aws` tool prints for a new key. */
export function awsKeyOf(text: string): AwsKey | undefined {
  const printed = objectIn(text);
  const inside = Json.safeParse(printed?.Credentials ?? printed?.AccessKey ?? printed).data;
  const [id, secret, session] =
    inside === undefined
      ? text.split(":")
      : [inside.AccessKeyId, inside.SecretAccessKey, inside.SessionToken];
  const sessionToken = session === "" ? undefined : session;
  return AwsKey.safeParse({ accessKeyId: id, secretAccessKey: secret, sessionToken }).data;
}

/** The JSON key file of a service account. */
export const googleKeyOf = (text: string): GoogleKey | undefined =>
  GoogleKey.safeParse(objectIn(text)).data;

/** `TENANT:CLIENT:SECRET`, or the JSON that `az ad sp create-for-rbac` prints. */
export function azureKeyOf(text: string): AzureKey | undefined {
  const [tenant, appId, ...password] = text.split(":");
  const parts = { tenant, appId, password: password.join(":") };
  return AzureKey.safeParse(objectIn(text) ?? parts).data;
}

interface KeyForm {
  /** One line for the keychain, or undefined when `text` is not such a key. */
  readonly short: (text: string) => string | undefined;
  readonly otherwise: string;
}

/** The providers whose key has parts; the others give one token, kept as it is. */
const FORMS: Partial<Readonly<Record<Connector, KeyForm>>> = {
  aws: {
    short: (text) => {
      const key = awsKeyOf(text);
      return key && [key.accessKeyId, key.secretAccessKey, key.sessionToken ?? []].flat().join(":");
    },
    otherwise: "Give the AWS key as ID:SECRET, or ID:SECRET:SESSION for a temporary one",
  },
  "google-cloud": {
    short: (text) => {
      const key = googleKeyOf(text);
      return key && JSON.stringify(key);
    },
    otherwise: "Give the whole JSON key file of a Google Cloud service account",
  },
  azure: {
    short: (text) => {
      const key = azureKeyOf(text);
      return key && [key.tenant, key.appId, key.password].join(":");
    },
    otherwise: "Give the Azure key as TENANT:CLIENT:SECRET",
  },
};

/** A key as typed, pasted or read from a variable, in the short form that is kept. */
export function connectorKeyFrom(connector: Connector, text: string): Result<ApiKey> {
  const form = FORMS[connector];
  if (form === undefined) return ApiKey.from(text.trim());
  const short = form.short(text.trim());
  return short === undefined
    ? err(aaError("USER_INVALID_ARGUMENT", form.otherwise))
    : ApiKey.from(short);
}
