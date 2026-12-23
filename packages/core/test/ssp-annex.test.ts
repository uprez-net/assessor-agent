import { describe, expect, test } from "bun:test";
import {
  ANNEX_IMPLEMENTATION_STATUS,
  ANNEX_OUTCOME,
  AnnexAssessmentOutcome,
  AssessmentOutcome,
  annexImplementationSource,
  annexOutcomeOf,
  annexResponsibility,
  isIsmPrincipleId,
  OUTCOME_OF_ANNEX,
} from "#src/index.ts";

describe("ASD's System Security Plan Annex Template words (#225)", () => {
  test("every outcome of ours has a word in the annex, and reads back as itself where it can", () => {
    for (const outcome of AssessmentOutcome.options) {
      const annex = ANNEX_OUTCOME[outcome];
      expect(AnnexAssessmentOutcome.options).toContain(annex);
      expect(ANNEX_IMPLEMENTATION_STATUS[outcome]).toBeDefined();
      const back = OUTCOME_OF_ANNEX[annex];
      if (outcome !== "Alternate control" && outcome !== "Not implemented")
        expect(back).toBe(outcome);
    }
    expect(Object.values(ANNEX_OUTCOME)).not.toContain("Partially Effective");
    expect(OUTCOME_OF_ANNEX["Partially Effective"]).toBeUndefined();
  });

  test("responsibility and source follow who implements the control", () => {
    expect(annexResponsibility("Effective", "Organisation")).toBe("System Owner");
    expect(annexResponsibility("Effective", "Provider")).toBe("External Service Provider");
    expect(annexResponsibility("Effective", "Shared")).toBe("Shared");
    expect(annexResponsibility("Effective", undefined)).toBe("Not Determined");
    expect(annexResponsibility("Not applicable", "Provider")).toBe("Not Applicable");
    expect(annexImplementationSource("Effective", "Organisation")).toBe("Self-Implemented");
    expect(annexImplementationSource("Ineffective", "Provider")).toBe("Inherited");
    expect(annexImplementationSource("Effective", "Shared")).toBe("Hybrid");
    expect(annexImplementationSource("No visibility", undefined)).toBe("Not Determined");
    expect(annexImplementationSource("Not applicable", "Shared")).toBe("Not Applicable");
  });

  test("a cell names an annex outcome in any case, and principle ids are told apart", () => {
    expect(annexOutcomeOf(" fully effective ")).toBe("Fully Effective");
    expect(annexOutcomeOf("Effective")).toBeUndefined();
    expect(isIsmPrincipleId("GOV-01")).toBe(true);
    expect(isIsmPrincipleId("rec-04")).toBe(true);
    expect(isIsmPrincipleId("ISM-0001")).toBe(false);
    expect(isIsmPrincipleId("GOV-1")).toBe(false);
  });
});
