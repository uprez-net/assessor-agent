import { aaError, err, ok, type Result } from "@aa/core";
import { asker, cloudDocument, listAll } from "#src/connectors/cloud/engine.ts";
import { textAt } from "#src/connectors/cloud/fields.ts";
import type { CloudReader, CloudReaderOptions, CloudScope } from "#src/connectors/cloud/types.ts";
import { bearer } from "#src/connectors/request.ts";
import { teamsOfKey, VERCEL_PROJECTS, VERCEL_READS } from "#src/connectors/vercel/reads.ts";
import { VERCEL_CALLS } from "#src/connectors/vercel/table.ts";

const WHOLE_ACCOUNT = aaError(
  "USER_KEY_REFUSED",
  "This token reaches the whole Vercel account. Make one whose scope is only the team in scope",
);

interface Team {
  readonly id: string;
  readonly slug: string;
  /** Its plan, such as `pro`, which says what Vercel offers it. */
  readonly plan: string | undefined;
}

/** Reads one or more Vercel teams, through the calls of `VERCEL_CALLS` and no others. */
export function vercelReader({ key, signal }: CloudReaderOptions): CloudReader {
  const ask = asker(VERCEL_CALLS, { authorise: bearer(key), signal });
  const teams = async (): Promise<Result<readonly Team[]>> => {
    const reached = await ask("token", {});
    if (!reached.ok) return reached;
    const ids = teamsOfKey(reached.value);
    if (ids === undefined) return err(WHOLE_ACCOUNT);
    const named: Team[] = [];
    for (const id of new Set(ids)) {
      const team = await ask("team", { teamId: id });
      if (!team.ok) return team;
      named.push({
        id,
        slug: textAt(team.value, "slug") ?? id,
        plan: textAt(team.value, "billing.plan"),
      });
    }
    return ok(named);
  };
  return {
    reads: VERCEL_READS,
    async account() {
      const named = await teams();
      return named.ok ? ok(named.value.map(({ slug }) => slug).join(", ")) : named;
    },
    async scopes() {
      const named = await teams();
      if (!named.ok) return named;
      const scopes: CloudScope[] = [];
      let cut = false;
      for (const { id, slug, plan } of named.value) {
        const source = `vercel.com/${slug}`;
        // The plan is not sent: it says which reads Vercel offers, and only their values are sent.
        const values: Record<string, string> =
          plan === undefined ? { teamId: id } : { teamId: id, plan };
        scopes.push({ label: `${slug}, every project`, source, values });
        const projects = await listAll(ask, VERCEL_PROJECTS, values);
        if (!projects.ok) return projects;
        cut ||= projects.value.cut;
        for (const project of projects.value.items) {
          const name = textAt(project, "name");
          const projectId = textAt(project, "id");
          if (name === undefined || projectId === undefined) continue;
          scopes.push({
            label: `${slug}, only ${name}`,
            source: `${source}/${name}`,
            values: { ...values, projectId },
          });
        }
      }
      return ok({ scopes, cut });
    },
    document: (read, { values, source }, range) =>
      cloudDocument(ask, read, { ...range, scope: values }, { provider: "Vercel", source }),
  };
}
