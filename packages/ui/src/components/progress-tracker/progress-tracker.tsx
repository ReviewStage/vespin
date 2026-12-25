import type { ReactNode } from "react";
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

export function ProgressTracker({ title, steps }: ProgressTrackerProps) {
  const total = steps.length;
  const count = steps.filter((step) => step.done).length;
  const progress = total ? count / total : 0;

  return (
    <div className="ui-progress" data-complete={count === total || undefined}>
      <div className="ui-progress__head">
        <h3 className="ui-progress__title" dir="auto" title={title}>
          {title}
        </h3>
        <span className="ui-progress__count" aria-hidden="true">
          <span className="ui-progress__digit" key={count}>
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
          <span className="ui-progress__shine" key={count} />
        </span>
      </div>

      <ul className="ui-progress__list">
        {steps.map((step, index) => {
          const checked = step.done === true;

          return (
            <li
              key={step.id}
              style={{
                animationDelay: `calc(var(--ui-progress-row-delay) + ${Math.min(index, 12)} * var(--ui-progress-row-step))`,
              }}
            >
              <button
                type="button"
                className="ui-progress__step"
                data-checked={checked}
                aria-disabled={checked || step.onPress === undefined}
                onClick={checked ? undefined : step.onPress}
              >
                <span className="ui-progress__check" aria-hidden="true">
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
              {step.detail !== undefined && !checked && (
                <div className="ui-progress__detail">{step.detail}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const num = new Intl.NumberFormat("en");
