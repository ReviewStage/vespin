import { GEMINI_GRADIENT, GEMINI_PATH, GEMINI_VIEW_BOX } from "@repo/brand/provider-marks";
import type { ModelProvider } from "@repo/features/models-wire";
import React, { useId } from "react";

// `tsx` executes imported workspace-package JSX with the classic runtime.
void React;

/**
 * gemini-spark.tsx -- Gemini's spark, verbatim from Google's product icon, for the two marks that name Gemini; the package's barrel exports neither this file nor its component.
 */

/**
 * Gemini's spark in Google's gradient, the one drawing of it, which
 * `HarnessMark` and `ProviderMark` both draw; its gradient's id is this mark's own, so two
 * marks on a page never share one.
 */
export function GeminiSpark({
  className,
  provider,
}: {
  readonly className: string;
  readonly provider?: ModelProvider | undefined;
}): React.JSX.Element {
  const gradient = useId();

  return (
    <svg
      className={className}
      data-provider={provider}
      viewBox={GEMINI_VIEW_BOX}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient
          id={gradient}
          x1={GEMINI_GRADIENT.x1}
          y1={GEMINI_GRADIENT.y1}
          x2={GEMINI_GRADIENT.x2}
          y2={GEMINI_GRADIENT.y2}
          gradientTransform={GEMINI_GRADIENT.transform}
          gradientUnits="userSpaceOnUse"
        >
          {GEMINI_GRADIENT.stops.map(({ offset, color }) => (
            <stop key={offset} offset={offset} stopColor={color} />
          ))}
        </linearGradient>
      </defs>
      <path fill={`url(#${gradient})`} d={GEMINI_PATH} />
    </svg>
  );
}
