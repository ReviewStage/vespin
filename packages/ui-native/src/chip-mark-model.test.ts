import type { ComputerApp, ComputerApps } from "@repo/features/agent-parts";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { describe, expect, it } from "vitest";
import { CHIP_MARK, chipMarkOf, keptComputerApps } from "./chip-mark-model.js";
import { GLYPH } from "./glyph.js";

function appsWith(app: ComputerApp): ComputerApps {
  return {
    byCall: new Map([["call-1", app]]),
    bySpelling: new Map([["safari", app]]),
    byMachine: new Map(),
  };
}

function safari(machineName = "Studio"): ComputerApp {
  return {
    id: "call-1",
    name: "Safari",
    bundleId: "com.apple.Safari",
    icon: undefined,
    window: {
      id: "window-1",
      mediaType: "image/png",
      width: 1280,
      height: 800,
      byteCount: 4096,
    },
    machine: { id: "machine-1", name: machineName, owner: { userId: "user-1", name: "Ada" } },
  };
}

describe("keptComputerApps", () => {
  it("keeps the apps it held when a delivery reads the same apps", () => {
    const held = appsWith(safari());

    expect(keptComputerApps(held, appsWith(safari()))).toBe(held);
  });

  it("takes the new apps once an app's icon lands", () => {
    const built = appsWith({ ...safari(), icon: "icon-1" });

    expect(keptComputerApps(appsWith(safari()), built)).toBe(built);
  });

  it("takes the new apps once the app's machine is renamed", () => {
    const built = appsWith(safari("Laptop"));

    expect(keptComputerApps(appsWith(safari()), built)).toBe(built);
  });
});

describe("chipMarkOf", () => {
  const held = {
    taskStatus: () => undefined,
    agentModel: () => undefined,
    managerFace: () => undefined,
    member: () => undefined,
    workspace: () => undefined,
    machine: () => undefined,
    macAppIcon: () => undefined,
  };

  const comment = { kind: ENTITY_KIND.COMMENT, agentId: "agent-1", threadId: "thread-1" } as const;

  it("marks a comment on a picture by the picture, and one on a page by the comment", () => {
    expect(chipMarkOf({ ...comment, mediaId: "media-1" }, held)).toMatchObject({
      kind: CHIP_MARK.GLYPH,
      glyph: GLYPH.IMAGE,
    });
    expect(chipMarkOf({ ...comment, pageId: "page-1" }, held)).toBeUndefined();
  });
});
