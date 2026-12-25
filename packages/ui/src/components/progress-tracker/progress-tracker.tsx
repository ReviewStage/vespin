import { type AnimationEvent, type ReactNode, useId } from "react";
import { useChanged } from "../../use-changed.js";
import { GLYPH_ARRIVAL, type GlyphArrival } from "../glyph-slot/glyph-slot.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";

export type ProgressStep = {
  id: string;
  label: string;
  done?: boolean | undefined;
  icon?: ReactNode;
  detail?: ReactNode;
  onPress?: (() => void) | undefined;
};

export type ProgressTrackerProps = {
  title: string;
  steps: readonly ProgressStep[];
};

function settleOwn(event: AnimationEvent<HTMLElement>): void {
  if (event.target === event.currentTarget) event.currentTarget.removeAttribute("data-arrival");
}

function playedOnce(arrival: GlyphArrival | undefined) {
  return { "data-arrival": arrival, onAnimationEnd: settleOwn };
}

export function ProgressTracker({ title, steps }: ProgressTrackerProps) {
  const total = steps.length;
  const count = steps.filter((step) => step.done).length;
  const progress = total ? count / total : 0;
  const counted = useChanged(count) ? GLYPH_ARRIVAL.CHECK : undefined;

  return (
    <div className="ui-progress" {...playedOnce(GLYPH_ARRIVAL.STEP)}>
      <div className="ui-progress__head">
        <h3 className="ui-progress__title" dir="auto" title={title}>
          {title}
        </h3>
        <span className="ui-progress__count" aria-hidden="true">
          <span className="ui-progress__digit" key={count} {...playedOnce(counted)}>
            {num.format(count)}
          </span>
          /{num.format(total)}
        </span>
      </div>

      <div
        className="ui-progress__bar"
        role="progressbar"
        aria-label={title}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={count}
        aria-valuetext={`${num.format(count)} of ${num.format(total)} done`}
      >
        <span className="ui-progress__fill" style={{ transform: `scaleX(${progress})` }}>
          <span className="ui-progress__shine" key={count} {...playedOnce(counted)} />
        </span>
      </div>

      <ul className="ui-progress__list">
        {steps.map((step, index) => (
          <TrackerStep key={step.id} step={step} index={index} />
        ))}
      </ul>
    </div>
  );
}

function TrackerStep({ step, index }: { step: ProgressStep; index: number }) {
  const checked = step.done === true;
  const changed = useChanged(checked);
  const detailId = useId();
  const detailed = step.detail !== undefined && !checked;

  return (
    <li
      {...playedOnce(GLYPH_ARRIVAL.STEP)}
      style={{
        animationDelay: `calc(var(--ui-progress-row-delay) + ${Math.min(index, 12)} * var(--ui-progress-row-step))`,
      }}
    >
      <button
        type="button"
        className="ui-progress__step"
        data-checked={checked}
        aria-disabled={checked || step.onPress === undefined}
        aria-describedby={detailed ? detailId : undefined}
        onClick={checked ? undefined : step.onPress}
      >
        <span
          className="ui-progress__check"
          {...playedOnce(changed && checked ? GLYPH_ARRIVAL.CHECK : undefined)}
          aria-hidden="true"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6.5 12.5l3.5 3.5 7.5-8" pathLength={1} />
          </svg>
        </span>
        <span className="ui-progress__label" title={step.label}>
          {checked && <VisuallyHidden>Done: </VisuallyHidden>}
          <span dir="auto">{step.label}</span>
        </span>
        {step.icon && (
          <span className="ui-progress__icon" aria-hidden="true">
            {step.icon}
          </span>
        )}
      </button>
      {detailed && (
        <div className="ui-progress__detail" id={detailId}>
          {step.detail}
        </div>
      )}
    </li>
  );
}

const num = new Intl.NumberFormat("en");
