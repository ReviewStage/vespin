import { describe, expect, it } from "vitest";
import {
  SURFACE_FAMILY,
  SURFACE_KIND,
  SURFACE_OPEN_ATTRIBUTE,
  SURFACE_PLATFORM,
  SURFACE_SOURCE,
  surfaceOpenAttributes,
} from "./surface-open.js";

describe("surfaceOpenAttributes", () => {
  it.each([
    { heldSome: true, heldNewest: true, source: SURFACE_SOURCE.LOCAL },
    { heldSome: true, heldNewest: false, source: SURFACE_SOURCE.MIXED },
    { heldSome: false, heldNewest: false, source: SURFACE_SOURCE.NETWORK },
  ])("reads an open holding some $heldSome and the newest $heldNewest as $source", (held) => {
    const attributes = surfaceOpenAttributes(
      { family: SURFACE_FAMILY.TRANSCRIPTS, kind: SURFACE_KIND.TRANSCRIPT, ...held },
      { rows: 3, cold: true, platform: SURFACE_PLATFORM.IOS },
    );

    expect(attributes[SURFACE_OPEN_ATTRIBUTE.SOURCE]).toBe(held.source);
  });
});
