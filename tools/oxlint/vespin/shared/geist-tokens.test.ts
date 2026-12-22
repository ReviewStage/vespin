import { describe, expect, it } from "vitest";

import { geistSteps, geistViolations } from "./geist-tokens.ts";

const steps = geistSteps(":root { --geist-gray-1000: light-dark(#171717, #EDEDED); }");

function refused(declaration: string): boolean {
  return geistViolations(`[data-ui-profile] { ${declaration}; }`, steps).length > 0;
}

describe("geistViolations", () => {
  it.each([
    "--ui-color-text: var(--geist-gray-1000)",
    "--ui-color-text: light-dark(#171717, #ededed)",
    "--ui-color-tint: color-mix(in srgb, var(--ui-color-accent) 12%, transparent)",
    "--color-link-underline: color-mix(in srgb, currentColor 32%, transparent)",
    "--ui-type-body-size: var(--geist-copy-14-size)",
    "--ui-type-reading-leading: calc(24 / 16)",
    "--radius-disc: 50%",
    "--ui-control-height: 32px",
  ])("takes %s", (declaration) => {
    expect(refused(declaration)).toBe(false);
  });

  it.each([
    "--ui-color-text: #123456",
    "--ui-color-text: red",
    "--ui-color-text: light-dark(#171717, #123456)",
    "--ui-color-scrim: rgba(0, 0, 0, 0.5)",
    "--ui-type-body-size: 15px",
    "--ui-type-body-weight: 550",
    "--ui-type-title-tracking: -0.5px",
    "--ui-card-radius: 14px",
    "--radius-card: 0.625rem",
  ])("refuses %s", (declaration) => {
    expect(refused(declaration)).toBe(true);
  });
});
