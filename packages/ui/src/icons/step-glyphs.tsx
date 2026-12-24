import React from "react";

void React;

export function StepOpenIcon(): React.JSX.Element {
  return (
    <svg
      className="ui-glyph ui-step-open"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="10" cy="10" r="9.25" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

export function StepDoneIcon(): React.JSX.Element {
  return (
    <svg
      className="ui-glyph ui-step-done"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <circle
        cx="10"
        cy="10"
        r="9.25"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path
        d="M6.8 10.3l2.04 2.04 4.37-4.67"
        pathLength={1}
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
