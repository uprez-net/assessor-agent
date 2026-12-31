import { describe, expect, test } from "bun:test";
import { CloudCategory, Connector, MAX_COLLECTED_DOCUMENTS } from "@aa/core";
import { AWS_REGIONS, AWS_SERVICES, type AwsRegion, awsTable } from "#src/connectors/aws/table.ts";
import { AZURE_CALLS, AZURE_SIGN_IN } from "#src/connectors/azure/table.ts";
import type { ConnectorCall, ConnectorTable } from "#src/connectors/calls.ts";
import { cloudReader } from "#src/connectors/cloud/readers.ts";
import type { CloudConnector } from "#src/connectors/cloud/types.ts";
import {
  GOOGLE_SERVICES,
  GOOGLE_SIGN_IN,
  type GoogleServiceName,
  googleTable,
} from "#src/connectors/google-cloud/table.ts";
import { VERCEL_CALLS } from "#src/connectors/vercel/table.ts";
import { optionsFor } from "./support.ts";

const services = <T extends string>(table: Record<T, unknown>) => Object.keys(table) as T[];
const TABLES: readonly ConnectorTable[] = [
  VERCEL_CALLS,
  ...services(AWS_SERVICES).map((name) => awsTable(name, "ap-southeast-2").table),
  ...services<GoogleServiceName>(GOOGLE_SERVICES).map(googleTable),
  AZURE_CALLS,
];
const CLOUDS = Connector.options.filter((name): name is CloudConnector => name !== "github");
const callsOf = (table: ConnectorTable) => Object.entries<ConnectorCall>(table.calls);

describe("the calls of the cloud connectors", () => {
  test("every read sent as a POST is one that only reads", () => {
    const posts = TABLES.flatMap((table) =>
      callsOf(table).flatMap(([name, { post }]) => (post === undefined ? [] : [name])),
    );
    const others = posts.filter((name) => !/^(?:Get|List|Describe|Lookup)[A-Z]/.test(name));
    expect(others).toEqual([
      "runtimeLogs",
      "projects.getIamPolicy",
      "entries.list",
      "policySummary",
    ]);
  });

  test("AWS's operation is the one the call is named after", () => {
    for (const name of services(AWS_SERVICES)) {
      for (const [call, { post, headers }] of callsOf(awsTable(name, "us-east-1").table)) {
        const operation = headers?.["x-amz-target"]?.split(".").at(-1) ?? post?.fixed?.Action;
        if (operation !== undefined) expect(operation).toBe(call);
      }
    }
  });

  test("nothing that gives a secret's value is listed", () => {
    const names = TABLES.flatMap((table) =>
      callsOf(table).map(([name, { path }]) => `${name} ${path}`),
    );
    expect(
      names.filter((name) => /GetSecretValue|decrypt|\/listKeys|secrets\/|:access/i.test(name)),
    ).toEqual([]);
  });

  test("every host is the provider's own", () => {
    const hosts = [...TABLES, GOOGLE_SIGN_IN, AZURE_SIGN_IN].map(({ origin }) => new URL(origin));
    for (const { hostname, protocol } of hosts) {
      expect(protocol).toBe("https:");
      expect(hostname).toMatch(
        /^(?:api\.vercel\.com|[\w.-]+\.amazonaws\.com|\w+\.googleapis\.com|management\.azure\.com|login\.microsoftonline\.com)$/,
      );
    }
    for (const region of Object.keys(AWS_REGIONS) as AwsRegion[]) {
      expect(awsTable("ec2", region).table.origin).toBe(`https://ec2.${region}.amazonaws.com`);
    }
    expect(awsTable("iam", "ap-southeast-2")).toMatchObject({
      region: "us-east-1",
      table: { origin: "https://iam.amazonaws.com" },
    });
  });
});

describe.each(CLOUDS)("the documents of %s", (connector) => {
  const { reads } = cloudReader(connector, optionsFor("not-used"));

  test("each has its own path, under its category, and fits one import", () => {
    const paths = reads.map(({ path }) => path);
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths.length).toBeLessThan(MAX_COLLECTED_DOCUMENTS);
    for (const { path, category, fields, title } of reads) {
      expect(path).toMatch(new RegExp(`^${category}/[a-z0-9-]+\\.txt$`));
      expect(fields.length).toBeGreaterThan(0);
      expect(title.length).toBeLessThan(100);
    }
  });

  test("each category has some, and only a log is asked for by time", () => {
    const used = new Set(reads.map(({ category }) => category));
    // Vercel keeps no data store of its own.
    const without = connector === "vercel" ? ["data"] : [];
    expect(CloudCategory.options.filter((category) => !used.has(category))).toEqual(
      without as never,
    );
    for (const { ranged, path } of reads) {
      if (ranged) expect(path).toMatch(/^(?:logging|compute\/deployments)/);
    }
  });

  test("a log that can hold personal data has a switch of its own, named as a form field", () => {
    for (const { ownSwitch, ranged } of reads.filter((read) => read.ownSwitch !== undefined)) {
      expect(ownSwitch).toMatch(/^[a-z][A-Za-z0-9]*$/);
      expect(ranged).toBe(true);
    }
  });
});
