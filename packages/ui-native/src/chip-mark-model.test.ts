// chip-mark-model.test.ts -- a chip leads with its entity's own mark where the app holds it, as the panel's does, and with its kind's glyph where it does not.

import { computerAppsOf } from "@repo/features/agent-parts";
import { AGENT_STATUS } from "@repo/features/agent-wire";
import { FIRING_MARK } from "@repo/features/automation-firing-mark";
import {
  AUTOMATION_RUN_STATUS,
  AUTOMATION_TRIGGER,
  type AutomationRunSummary,
} from "@repo/features/automation-wire";
import { DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { LINK_SITE } from "@repo/features/link-site";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { MESSAGE_ROLE } from "@repo/wire";
import { describe, expect, it } from "vitest";
import {
  automationChipMark,
  CHIP_MARK,
  type ChipMarksHeld,
  chipMarkOf,
  entityFound,
  machineChipMark,
  withKeptAppIcons,
} from "./chip-mark-model.js";
import { GLYPH } from "./glyph.js";
import { STATUS_TONE } from "./tokens/status-tone.js";

const RELAY = { id: "w-relay", name: "Relay" };

const FACE = { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.PINK };

const HELD: ChipMarksHeld = {
  taskStatus: (taskId) => (taskId === "t-alerts" ? TASK_STATUS.IN_PROGRESS : undefined),
  // Note that the Manager runs on a model too, so its chip wears its face over its harness's mark.
  agentModel: (agentId) =>
    agentId === "a-1" || agentId === "a-manager" ? "anthropic/claude-opus-5.5" : undefined,
  managerFace: (agentId) => (agentId === "a-manager" ? { face: FACE, working: true } : undefined),
  member: (userId) =>
    userId === "u-grace" ? { name: "Grace Hopper", picture: undefined } : undefined,
  workspace: (slug) => (slug === "relay" ? RELAY : undefined),
  macAppIcon: (app) => (app === "com.apple.Safari" ? "data:image/png;base64,c2FmYXJp" : undefined),
};

describe("a chip's mark", () => {
  it("is its entity's own where the app holds it: a task's status, an agent's harness, a Manager's face, a person's face, a workspace's tile", () => {
    expect(chipMarkOf({ kind: ENTITY_KIND.PLAN, taskId: "t-alerts" }, HELD)).toEqual({
      kind: CHIP_MARK.GLYPH,
      glyph: GLYPH.STATUS_IN_PROGRESS,
      tone: STATUS_TONE.WORKING,
    });
    expect(chipMarkOf({ kind: ENTITY_KIND.AGENT, agentId: "a-1" }, HELD)).toEqual({
      kind: CHIP_MARK.HARNESS,
      harness: MODEL_PROVIDER.ANTHROPIC,
    });
    expect(chipMarkOf({ kind: ENTITY_KIND.AGENT, agentId: "a-manager" }, HELD)).toEqual({
      kind: CHIP_MARK.MANAGER,
      face: FACE,
      working: true,
    });
    expect(chipMarkOf({ kind: ENTITY_KIND.PERSON, userId: "u-grace" }, HELD)).toEqual({
      kind: CHIP_MARK.FACE,
      name: "Grace Hopper",
      picture: undefined,
    });
    expect(chipMarkOf({ kind: ENTITY_KIND.WORKSPACE, workspace: "relay" }, HELD)).toEqual({
      kind: CHIP_MARK.TILE,
      workspace: RELAY,
    });
  });

  // Note that the regression this catches is a link to an integration's page, a Notion page's say, drawn with the link's globe, as the panel never draws it.
  it("is a link's provider's mark, or its well-known site's", () => {
    const page = "https://example.com/page";

    expect(
      chipMarkOf(
        { kind: ENTITY_KIND.LINK, provider: INTEGRATION_PROVIDER.NOTION, url: page },
        HELD,
      ),
    ).toEqual({ kind: CHIP_MARK.PROVIDER, provider: INTEGRATION_PROVIDER.NOTION });
    expect(
      chipMarkOf({ kind: ENTITY_KIND.LINK, site: LINK_SITE.YOUTUBE, url: page }, HELD),
    ).toEqual({ kind: CHIP_MARK.SITE, site: LINK_SITE.YOUTUBE });
  });

  // Note that the regression this catches is a Manager's task link, which names its task by its number, drawn with the bare task glyph rather than its status ring.
  it("is a task's status ring where its link names it by its number, once its id is found", () => {
    const numbered = { kind: ENTITY_KIND.PLAN, taskId: "5952" } as const;

    expect(chipMarkOf(entityFound(numbered, "t-alerts"), HELD)).toEqual({
      kind: CHIP_MARK.GLYPH,
      glyph: GLYPH.STATUS_IN_PROGRESS,
      tone: STATUS_TONE.WORKING,
    });
    expect(chipMarkOf(entityFound(numbered, undefined), HELD)).toBeUndefined();
  });

  // Note that the regression this catches is an MCP server's or tool's chip drawn with the server glyph, as the panel's never is.
  it("is an MCP server's or tool's provider's mark, and the app's own mark for the app", () => {
    expect(
      chipMarkOf({ kind: ENTITY_KIND.SERVER, provider: INTEGRATION_PROVIDER.LINEAR }, HELD),
    ).toEqual({ kind: CHIP_MARK.PROVIDER, provider: INTEGRATION_PROVIDER.LINEAR });
    expect(
      chipMarkOf(
        { kind: ENTITY_KIND.TOOL, provider: INTEGRATION_PROVIDER.SENTRY, tool: "search_issues" },
        HELD,
      ),
    ).toEqual({ kind: CHIP_MARK.PROVIDER, provider: INTEGRATION_PROVIDER.SENTRY });
    expect(chipMarkOf({ kind: ENTITY_KIND.APP, taskId: "t-alerts" }, HELD)).toEqual({
      kind: CHIP_MARK.BRAND,
    });
  });

  // Note that the regression this catches is an automation's chip drawn with the automation glyph, rather than what fires it and the working mark while it runs, as its row and the panel's chip draw it.
  it("is what fires an automation, giving way to the working mark while its newest run works", () => {
    const webhook = { kind: AUTOMATION_TRIGGER.WEBHOOK } as const;

    const working: AutomationRunSummary = {
      id: "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
      firing: { kind: "manual" },
      status: AUTOMATION_RUN_STATUS.STARTED,
      reason: null,
      agent: { id: "a-run", title: null, status: AGENT_STATUS.RUNNING },
      firedAt: 2,
      settledAt: null,
    };

    expect(automationChipMark({ trigger: webhook, lastRun: null })).toEqual({
      kind: CHIP_MARK.AUTOMATION,
      firing: { kind: FIRING_MARK.WEBHOOK },
      working: false,
    });
    expect(automationChipMark({ trigger: webhook, lastRun: working })).toEqual({
      kind: CHIP_MARK.AUTOMATION,
      firing: { kind: FIRING_MARK.WEBHOOK },
      working: true,
    });
  });

  // Note that the regression this catches is an app's chip drawn with the app glyph where a machine posted its icon, or where a call in the conversation kept one, as the panel's never is.
  it("is an app on a Mac's icon as a machine posted it, else as a call in the conversation kept it, else the app to ask the reader's Macs for", () => {
    const kept = "e4a7c1f2-93b6-4d08-8a5e-6b1f0c2d9e47";

    const conversation = computerAppsOf([
      {
        id: "turn-1",
        role: MESSAGE_ROLE.ASSISTANT,
        parts: [
          {
            type: "tool-computer",
            toolCallId: "read-1",
            state: "output-available",
            input: { action: "get_app_state", app: "Xcode" },
            output: {
              status: "ran",
              app: {
                name: "Xcode",
                bundleId: "com.apple.dt.Xcode",
                refused: false,
                icon: {
                  picture: {
                    id: kept,
                    mediaType: "image/png",
                    width: 64,
                    height: 64,
                    byteCount: 4_100,
                  },
                },
              },
            },
          },
        ],
      },
    ]);

    const markOf = withKeptAppIcons(
      (entity) => chipMarkOf(entity, HELD),
      conversation,
      (id) => `kept:${id}`,
    );

    expect(markOf({ kind: ENTITY_KIND.MAC_APP, app: "com.apple.Safari" })).toEqual({
      kind: CHIP_MARK.APP_ICON,
      app: "com.apple.Safari",
      icon: "data:image/png;base64,c2FmYXJp",
    });
    expect(markOf({ kind: ENTITY_KIND.MAC_APP, app: "com.apple.dt.Xcode" })).toEqual({
      kind: CHIP_MARK.APP_ICON,
      app: "com.apple.dt.Xcode",
      icon: `kept:${kept}`,
    });
    expect(markOf({ kind: ENTITY_KIND.MAC_APP, app: "com.apple.Notes" })).toEqual({
      kind: CHIP_MARK.APP_ICON,
      app: "com.apple.Notes",
      icon: undefined,
    });
  });

  // Note that the regression this catches is a machine's chip drawn as a bare Mac whatever it is and wherever it stands, as the panel's never is.
  it("is a machine's device glyph wearing the dot of whether it is online", () => {
    expect(machineChipMark({ platform: DEVICE_PLATFORM.LINUX, online: true })).toEqual({
      kind: CHIP_MARK.MACHINE,
      glyph: GLYPH.HOST,
      tone: STATUS_TONE.COMPLETE,
    });
    expect(machineChipMark({ platform: DEVICE_PLATFORM.DARWIN, online: false })).toEqual({
      kind: CHIP_MARK.MACHINE,
      glyph: GLYPH.MAC,
      tone: STATUS_TONE.NEUTRAL,
    });
  });

  // Note that the regression this catches is a file's chip drawn with the plain page glyph rather than its type's icon in its ink, as the window's file tree draws it.
  it("is a file's type icon", () => {
    expect(chipMarkOf({ kind: ENTITY_KIND.FILE, path: "src/members/invite.ts" }, HELD)).toEqual({
      kind: CHIP_MARK.FILE,
      asset: "FileTypeIcons/typescript",
    });
  });

  it("is none, leaving its kind's glyph, where the app holds nothing of it or the kind wears no mark of its own", () => {
    expect(chipMarkOf({ kind: ENTITY_KIND.PLAN, taskId: "t-unread" }, HELD)).toBeUndefined();
    expect(
      chipMarkOf({ kind: ENTITY_KIND.REPOSITORY, repository: "ada/relay" }, HELD),
    ).toBeUndefined();
  });
});
