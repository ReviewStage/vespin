// chip-mark-model.ts -- which mark a chip leads with for the entity it names, from what the app holds of it, as the panel's `entity-mark.tsx` reads it.

import { type ComputerApps, computerAppNamed } from "@repo/features/agent-parts";
import { type FiringMark, firingMark } from "@repo/features/automation-firing-mark";
import {
  AUTOMATION_RUN_STANDING,
  automationRunStanding,
} from "@repo/features/automation-list-model";
import type { AutomationSummary } from "@repo/features/automation-wire";
import { ENTITY_KIND, type Entity } from "@repo/features/entity-kind";
import type { IntegrationProvider } from "@repo/features/integration-wire";
import type { LinkSite } from "@repo/features/link-site";
import type { ManagerFace } from "@repo/features/manager-face";
import { providerOf } from "@repo/features/model-label";
import type { ModelProvider } from "@repo/features/models-wire";
import { TASK_STATUS_TONE } from "@repo/features/task-standing-words";
import type { TaskStatus } from "@repo/features/task-wire";
import type { WorkspaceMachine } from "@repo/features/workspace-wire";
import { fileTypeAsset } from "./file-type-look.js";
import { type Glyph, runsOnGlyph } from "./glyph.js";
import type { PictureRef } from "./picture-source.js";
import { STATUS_MARK_SYMBOL } from "./status-mark-model.js";
import { STATUS_TONE, type StatusTone } from "./tokens/status-tone.js";
import type { SwitcherWorkspace } from "./workspace-tile.js";

/** The kinds of mark a chip may lead with beyond its kind's own glyph. */
export const CHIP_MARK = {
  /** A glyph in a tone, such as a task's status ring. */
  GLYPH: "glyph",
  /** A person's photo, or their letters where none is held. */
  FACE: "face",
  /** The mark of the harness an agent runs in. */
  HARNESS: "harness",
  /** A Manager's face, livelier while it works. */
  MANAGER: "manager",
  /** A workspace's tile. */
  TILE: "tile",
  /** The mark of the integration a link's page is on, as the desktop draws it. */
  PROVIDER: "provider",
  /** The mark of the well-known site a link's page is on, as the desktop draws it. */
  SITE: "site",
  /** Our own Keel mark, which the app itself leads with. */
  BRAND: "brand",
  /** What fires an automation, giving way to the working mark while its newest run works, as its row leads. */
  AUTOMATION: "automation",
  /** An app on a Mac by its own icon, as the Dock draws it. */
  APP_ICON: "app-icon",
  /** A machine's device glyph wearing the dot of whether it is online, as the panel's machine chip leads. */
  MACHINE: "machine",
  /** A file's type icon in its ink, as the window's file tree draws it. */
  FILE: "file",
} as const;

/** What a chip leads with for the entity it names, where the app holds it. */
export type ChipMark =
  | { readonly kind: typeof CHIP_MARK.GLYPH; readonly glyph: Glyph; readonly tone: StatusTone }
  | {
      readonly kind: typeof CHIP_MARK.FACE;
      readonly name: string;
      readonly picture?: string | undefined;
    }
  | { readonly kind: typeof CHIP_MARK.HARNESS; readonly harness: ModelProvider }
  | {
      readonly kind: typeof CHIP_MARK.MANAGER;
      readonly face: ManagerFace;
      readonly working: boolean;
    }
  | { readonly kind: typeof CHIP_MARK.TILE; readonly workspace: SwitcherWorkspace }
  | { readonly kind: typeof CHIP_MARK.PROVIDER; readonly provider: IntegrationProvider }
  | { readonly kind: typeof CHIP_MARK.SITE; readonly site: LinkSite }
  | { readonly kind: typeof CHIP_MARK.BRAND }
  | {
      readonly kind: typeof CHIP_MARK.AUTOMATION;
      readonly firing: FiringMark;
      readonly working: boolean;
    }
  | {
      readonly kind: typeof CHIP_MARK.APP_ICON;
      /** The app as its mention names it, whose icon is asked of the reader's own Macs where none is held (`AppIconAskProvider`). */
      readonly app: string;
      /** Its icon as a Mac posted it or a call kept it; none where the app holds neither. */
      readonly icon: PictureRef | undefined;
    }
  | { readonly kind: typeof CHIP_MARK.MACHINE; readonly glyph: Glyph; readonly tone: StatusTone }
  /** The asset catalog's name of the file's type icon (`fileTypeAsset`). */
  | { readonly kind: typeof CHIP_MARK.FILE; readonly asset: string };

/** An entity's mark by what the app holds of it; none where it holds nothing, which leaves the chip its kind's glyph. */
export type ChipMarkOf = (entity: Entity) => ChipMark | undefined;

/** What the app holds that a chip's mark is read from, each by the id an entity names it by; none for what it doesn't hold. */
export interface ChipMarksHeld {
  readonly taskStatus: (taskId: string) => TaskStatus | undefined;
  /** The catalog id of the model an agent runs on, which its harness is read off. */
  readonly agentModel: (agentId: string) => string | undefined;
  /** A Manager's face, and whether it works, which its face wears; none for any other agent. */
  readonly managerFace: (
    agentId: string,
  ) => { readonly face: ManagerFace; readonly working: boolean } | undefined;
  readonly member: (
    userId: string,
  ) => { readonly name: string; readonly picture: string | undefined } | undefined;
  /** A workspace by its slug, a former one included, as its tile draws it. */
  readonly workspace: (slug: string) => SwitcherWorkspace | undefined;
  /** An app on a Mac's icon, by its bundle id or its name, on the machine named where one is; none where no Mac sent one. */
  readonly macAppIcon: (app: string, machine: string | undefined) => PictureRef | undefined;
}

/** A task's status ring in its tone, as its row draws it; none while its status is unread. */
function taskMark(status: TaskStatus | undefined): ChipMark | undefined {
  return status === undefined
    ? undefined
    : { kind: CHIP_MARK.GLYPH, glyph: STATUS_MARK_SYMBOL[status], tone: TASK_STATUS_TONE[status] };
}

/** The mark a link's chip leads with, as the panel's leads it (`ProviderMark` of its provider or its site): its integration's, or its well-known site's. */
function linkMark(link: Extract<Entity, { readonly kind: typeof ENTITY_KIND.LINK }>): ChipMark {
  return "site" in link
    ? { kind: CHIP_MARK.SITE, site: link.site }
    : { kind: CHIP_MARK.PROVIDER, provider: link.provider };
}

/**
 * An automation's chip's mark, or one of its runs', as its row leads and the
 * panel's chip draws it (`automationActor`): what fires it, a provider's own
 * mark among them, giving way to the working mark while its newest run works.
 */
export function automationChipMark(
  automation: Pick<AutomationSummary, "trigger" | "lastRun">,
): ChipMark {
  return {
    kind: CHIP_MARK.AUTOMATION,
    firing: firingMark(automation.trigger),
    working: automationRunStanding(automation.lastRun) === AUTOMATION_RUN_STANDING.WORKING,
  };
}

/**
 * A machine's chip's mark, as the panel's draws it (`MachineMark`): its
 * device's glyph, a Linux server's or a Mac's, wearing a dot in the finished
 * tone while it is online and the neutral one while it is not.
 */
export function machineChipMark(machine: Pick<WorkspaceMachine, "platform" | "online">): ChipMark {
  return {
    kind: CHIP_MARK.MACHINE,
    glyph: runsOnGlyph({ cloud: false, platform: machine.platform }),
    tone: machine.online ? STATUS_TONE.COMPLETE : STATUS_TONE.NEUTRAL,
  };
}

/**
 * `entity` with the task its link names by its number named by the id the
 * app found for it (`ChipNamed`'s `foundTaskId`), so its mark is read as a
 * link by the task's id reads it; as it stands where none was found or it
 * names no task.
 */
export function entityFound(entity: Entity, foundTaskId: string | undefined): Entity {
  return foundTaskId === undefined || !("taskId" in entity)
    ? entity
    : { ...entity, taskId: foundTaskId };
}

/**
 * The mark a chip leads with for `entity`, as the panel's chip does: a task
 * (or a version of its description) its status ring in its tone, a Manager
 * its face, any other agent its harness's mark, a person their face, a workspace its tile, a
 * link its provider's mark (`linkMark`), an MCP server or one of its tools its
 * provider's mark, a file its type's icon in its ink, the app our own Keel
 * mark, and an app on a Mac its own
 * icon, as a Mac posted it, else as the reader's own Macs answer when
 * asked (`AppIconAskProvider`). Every other kind, and any the app holds
 * nothing of, keeps its kind's own glyph.
 */
export function chipMarkOf(entity: Entity, held: ChipMarksHeld): ChipMark | undefined {
  switch (entity.kind) {
    case ENTITY_KIND.PLAN:
      return taskMark(held.taskStatus(entity.taskId));
    case ENTITY_KIND.VERSION:
      return taskMark(held.taskStatus(entity.taskId));
    case ENTITY_KIND.AGENT: {
      const manager = held.managerFace(entity.agentId);

      if (manager !== undefined) return { kind: CHIP_MARK.MANAGER, ...manager };
      const model = held.agentModel(entity.agentId);
      const harness = model === undefined ? undefined : providerOf(model);

      return harness === undefined ? undefined : { kind: CHIP_MARK.HARNESS, harness };
    }

    case ENTITY_KIND.PERSON: {
      const member = held.member(entity.userId);

      return member === undefined ? undefined : { kind: CHIP_MARK.FACE, ...member };
    }

    case ENTITY_KIND.LINK:
      return linkMark(entity);
    case ENTITY_KIND.FILE:
      return { kind: CHIP_MARK.FILE, asset: fileTypeAsset(entity.path) };
    case ENTITY_KIND.SERVER:
    case ENTITY_KIND.TOOL:
      return { kind: CHIP_MARK.PROVIDER, provider: entity.provider };
    case ENTITY_KIND.APP:
      return { kind: CHIP_MARK.BRAND };
    case ENTITY_KIND.MAC_APP:
      return {
        kind: CHIP_MARK.APP_ICON,
        app: entity.app,
        icon: held.macAppIcon(entity.app, entity.machine),
      };

    case ENTITY_KIND.WORKSPACE: {
      const workspace = held.workspace(entity.workspace);

      return workspace === undefined ? undefined : { kind: CHIP_MARK.TILE, workspace };
    }

    default:
      return undefined;
  }
}

/**
 * `markOf` under a conversation, where an app on a Mac no machine sent an
 * icon for leads with the icon a `computer` call kept for it there, on the
 * machine its mention names, else on any, as the panel's `MacAppMark` reads
 * the conversation's calls after the icons the reader's machines posted.
 */
export function withKeptAppIcons(
  markOf: ChipMarkOf,
  apps: ComputerApps,
  keptIcon: (pictureId: string) => PictureRef,
): ChipMarkOf {
  return (entity) => {
    const held = markOf(entity);

    if (held?.kind !== CHIP_MARK.APP_ICON || held.icon !== undefined) return held;

    if (entity.kind !== ENTITY_KIND.MAC_APP) return held;

    const used =
      computerAppNamed(apps, entity.app, entity.machine) ?? computerAppNamed(apps, entity.app);

    return used?.icon === undefined ? held : { ...held, icon: keptIcon(used.icon) };
  };
}
