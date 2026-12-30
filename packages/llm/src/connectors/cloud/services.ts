import type { ConnectorCall } from "#src/connectors/calls.ts";

/** Which service answers each call, for a provider whose services have their own hosts. */
export function serviceOfCall<Name extends string>(
  services: Readonly<Record<Name, { readonly calls: Readonly<Record<string, ConnectorCall>> }>>,
): ReadonlyMap<string, Name> {
  return new Map(
    (Object.keys(services) as Name[]).flatMap((service) =>
      Object.keys(services[service].calls).map((call): [string, Name] => [call, service]),
    ),
  );
}
