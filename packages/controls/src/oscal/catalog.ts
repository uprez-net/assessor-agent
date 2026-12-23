import { Control, err, type IsmId, ok, type Result } from "@aa/core";
import { malformed } from "#src/errors.ts";
import { ismIdFromOscal, isPrincipleId } from "#src/oscal/ids.ts";
import type { OscalControl, OscalGroup, OscalPart, OscalProp } from "#src/oscal/schema.ts";

/**
 * OSCAL prop and part names in ASD's ISM catalogue, as checked against releases 2026.09.4 and
 * 2026.12.18 (which no longer marks Essential Eight maturity levels, so `essentialEight` is empty). ASD's
 * own props carry its namespace; OSCAL's (`sort-id`, `label`) carry none and are not read. The
 * guidance is each group's `overview` part (ASD writes no guidance on a control itself).
 */
export const ISM_PROP_NAMESPACE = "https://cyber.gov.au/ns/ism/oscal/3.0";
const PROP = {
  revision: "revision",
  updated: "updated",
  applicability: "applicability",
  essentialEight: "essential-eight-applicability",
} as const;
const PART = { statement: "statement", guidance: "overview" } as const;

const propValues = (props: readonly OscalProp[], name: string): string[] =>
  props
    .filter((prop) => prop.ns === ISM_PROP_NAMESPACE && prop.name === name)
    .map((prop) => prop.value);

const wholeNumber = (value: string | undefined): number | undefined =>
  value !== undefined && /^\d+$/.test(value) ? Number(value) : undefined;

/** The prose of a part and every part nested in it, one paragraph per line. */
function proseOf(part: OscalPart): string {
  return [part.prose ?? "", ...(part.parts ?? []).map(proseOf)].filter(Boolean).join("\n");
}

const partProse = (parts: readonly OscalPart[], name: string): string | undefined => {
  const found = parts.filter((part) => part.name === name);
  return found.length === 0 ? undefined : found.map(proseOf).join("\n");
};

/** Guidance on the control itself, else on the nearest group around it, else none. */
function guidanceFor(control: OscalControl, ancestors: readonly OscalGroup[]): string {
  const own = partProse(control.parts, PART.guidance);
  if (own !== undefined) return own;
  for (const group of [...ancestors].reverse()) {
    const inherited = partProse(group.parts, PART.guidance);
    if (inherited !== undefined) return inherited;
  }
  return "";
}

function toControl(control: OscalControl, ancestors: readonly OscalGroup[]): Result<Control> {
  const ismId = ismIdFromOscal(control.id);
  const parsed = Control.safeParse({
    ismId,
    revision: wholeNumber(propValues(control.props, PROP.revision)[0]),
    updated: propValues(control.props, PROP.updated)[0],
    statement: partProse(control.parts, PART.statement),
    guidance: guidanceFor(control, ancestors),
    applicability: propValues(control.props, PROP.applicability),
    essentialEight: propValues(control.props, PROP.essentialEight),
    family: ancestors[0]?.title,
    ...(ancestors.length > 2 ? { section: ancestors[1]?.title } : {}),
    topic: ancestors.at(-1)?.title,
  });
  return parsed.success
    ? ok(parsed.data)
    : err(malformed("ISM catalogue has a malformed control", parsed.error));
}

function* walk(
  groups: readonly OscalGroup[],
  ancestors: readonly OscalGroup[],
): Generator<Result<Control>> {
  for (const group of groups) {
    const path = [...ancestors, group];
    for (const control of group.controls) {
      if (!isPrincipleId(control.id)) yield toControl(control, path);
    }
    yield* walk(group.groups, path);
  }
}

/**
 * Every control in an OSCAL catalogue, sorted by ISM id; fails on a malformed or repeated one.
 * ASD's cyber security principles (`ism-principle-gov-01` and so on) sit in the catalogue too, but
 * they are not controls an assessment gives an outcome to, so they are left out.
 */
export function controlsFromCatalog(groups: readonly OscalGroup[]): Result<Control[]> {
  const byId = new Map<IsmId, Control>();
  for (const result of walk(groups, [])) {
    if (!result.ok) return result;
    if (byId.has(result.value.ismId)) {
      return err(malformed("ISM catalogue lists a control twice"));
    }
    byId.set(result.value.ismId, result.value);
  }
  return ok([...byId.values()].sort((a, b) => (a.ismId < b.ismId ? -1 : 1)));
}
