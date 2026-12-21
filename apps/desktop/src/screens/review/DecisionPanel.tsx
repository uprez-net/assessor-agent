import { AssessmentMethod, AssessmentOutcome } from "@aa/core";
import {
  DETAILS_LABELS,
  KEY_HELP,
  type KeyPress,
  RESPONSIBILITIES,
  type ReviewState,
} from "@aa/ui/pure";

/** Every outcome, by the number the outcome step takes (1 on). */
const OUTCOMES = AssessmentOutcome.options;
const METHODS = AssessmentMethod.options;

export interface DecisionPanelProps {
  readonly state: ReviewState;
  readonly press: (key: KeyPress) => void;
  /** Replaces the text of the reason or a typed details step, checked as typed keys are. */
  readonly type: (text: string) => void;
}

const ENTER: KeyPress = { input: "", enter: true };
const ESC: KeyPress = { input: "", escape: true };

function Buttons({ press, next }: { press: DecisionPanelProps["press"]; next: string }) {
  return (
    <div className="form-actions">
      <button type="button" className="button" onClick={() => press(ENTER)}>
        {next}
      </button>
      <button type="button" className="button button-quiet" onClick={() => press(ESC)}>
        Cancel
      </button>
    </div>
  );
}

/**
 * What the assessor is doing on the selected control (P14-T11), drawn from the review state's
 * mode: choosing an outcome, writing the justification (required for an edit or a reject), the
 * details form one step at a time (only the steps the outcome calls for), or the keys.
 */
export function DecisionPanel({ state, press, type }: DecisionPanelProps) {
  const { mode } = state;
  switch (mode.kind) {
    case "outcome":
      return (
        <fieldset className="panel decision">
          <legend className="panel-title">
            {mode.action === "edit" ? "Your outcome" : "Reject: the outcome instead"}
          </legend>
          {OUTCOMES.map((outcome, index) => (
            <label key={outcome} className="choice">
              <input
                type="radio"
                name="outcome"
                checked={mode.choice === index}
                onChange={() => press({ input: String(index + 1) })}
              />
              {outcome}
            </label>
          ))}
          <Buttons press={press} next="Next: the justification" />
        </fieldset>
      );
    case "reason":
      return (
        <div className="panel decision">
          <label htmlFor="review-reason" className="field-label">
            Justification for {mode.outcome}
            {mode.action !== "accept" && <span className="required"> (required)</span>}
          </label>
          <textarea
            id="review-reason"
            rows={4}
            value={mode.text}
            onChange={(e) => type(e.target.value)}
          />
          <Buttons press={press} next="Save the decision" />
        </div>
      );
    case "details": {
      const label = DETAILS_LABELS[mode.step];
      if (mode.step === "responsibility")
        return (
          <fieldset className="panel decision">
            <legend className="panel-title">{label}</legend>
            {RESPONSIBILITIES.map((choice, index) => (
              <label key={choice ?? "none"} className="choice">
                <input
                  type="radio"
                  name="responsibility"
                  checked={mode.choice === index}
                  onChange={() => press({ input: String(index) })}
                />
                {choice ?? "Not set"}
              </label>
            ))}
            <Buttons press={press} next="Next" />
          </fieldset>
        );
      if (mode.step === "methods")
        return (
          <fieldset className="panel decision">
            <legend className="panel-title">{label}</legend>
            {METHODS.map((method, index) => (
              <label key={method} className="choice">
                <input
                  type="checkbox"
                  checked={mode.draft.methods.includes(method)}
                  onChange={() => press({ input: String(index + 1) })}
                />
                {method}
              </label>
            ))}
            <Buttons press={press} next="Next" />
          </fieldset>
        );
      return (
        <div className="panel decision">
          <label htmlFor="review-detail" className="field-label">
            {label}
          </label>
          <textarea
            id="review-detail"
            rows={mode.step === "remediationDue" ? 1 : 3}
            value={mode.text}
            onChange={(e) => type(e.target.value)}
          />
          <span className="field-hint">Leave it empty to clear it.</span>
          <Buttons press={press} next="Next" />
        </div>
      );
    }
    case "help":
      return (
        <section className="panel decision" aria-label="Review keys">
          <dl className="facts">
            {KEY_HELP.map(([keys, does]) => (
              <div key={keys} className="fact">
                <dt>
                  <kbd>{keys}</kbd>
                </dt>
                <dd>{does}</dd>
              </div>
            ))}
          </dl>
          <button type="button" className="button" onClick={() => press(ESC)}>
            Close
          </button>
        </section>
      );
    case "saving":
      return <p className="turn-pending">Recording…</p>;
    default:
      return null;
  }
}
