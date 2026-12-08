import { describe, expect, it } from "vitest";
import {
  SURFACE_FAMILY,
  SURFACE_KIND,
  SURFACE_OPEN_ATTRIBUTE,
  SURFACE_PLACEHOLDER,
  SURFACE_PLATFORM,
  SURFACE_SOURCE,
  surfaceOpenAttributes,
  visitedOpens,
} from "./surface-open.js";

describe("surfaceOpenAttributes", () => {
  it.each([
    { heldSome: true, heldNewest: true, source: SURFACE_SOURCE.LOCAL },
    { heldSome: true, heldNewest: false, source: SURFACE_SOURCE.MIXED },
    { heldSome: false, heldNewest: false, source: SURFACE_SOURCE.NETWORK },
  ])("reads an open holding some $heldSome and the newest $heldNewest as $source", (held) => {
    const attributes = surfaceOpenAttributes(
      {
        family: SURFACE_FAMILY.TRANSCRIPTS,
        kind: SURFACE_KIND.TRANSCRIPT,
        visited: false,
        switched: false,
        ...held,
      },
      {
        rows: 3,
        cold: true,
        platform: SURFACE_PLATFORM.IOS,
        placeholder: SURFACE_PLACEHOLDER.NONE,
      },
    );

    expect(attributes[SURFACE_OPEN_ATTRIBUTE.SOURCE]).toBe(held.source);
  });

  it("reports the open's family switch as it stood when the open began", () => {
    const attributes = surfaceOpenAttributes(
      {
        family: SURFACE_FAMILY.MESSAGES,
        kind: SURFACE_KIND.CHAT,
        heldSome: true,
        heldNewest: true,
        visited: true,
        switched: true,
      },
      {
        rows: 12,
        cold: false,
        platform: SURFACE_PLATFORM.DESKTOP,
        placeholder: SURFACE_PLACEHOLDER.NONE,
      },
    );

    expect(attributes[SURFACE_OPEN_ATTRIBUTE.SWITCH]).toBe(true);
  });
});

describe("visitedOpens", () => {
  it("reads a subject as visited only once it was opened before", () => {
    const wasVisited = visitedOpens();

    expect([
      wasVisited(SURFACE_KIND.TRANSCRIPT, "a"),
      wasVisited(SURFACE_KIND.TRANSCRIPT, "b"),
      wasVisited(SURFACE_KIND.TRANSCRIPT, "a"),
    ]).toEqual([false, false, true]);
  });
});
