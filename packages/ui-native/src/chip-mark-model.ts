import { STATUS_TONE, type StatusTone } from "@repo/brand/status-tone";
import { type ComputerApp, type ComputerApps, computerAppNamed } from "@repo/features/agent-parts";
import { type FiringMark, firingMark } from "@repo/features/automation-firing-mark";
import {
  AUTOMATION_RUN_STANDING,
  automationRunStanding,
} from "@repo/features/automation-list-model";
import type { AutomationSummary } from "@repo/features/automation-wire";
import { ENTITY_KIND, type Entity } from "@repo/features/entity-kind";
import { INTEGRATION_PROVIDER, type IntegrationProvider } from "@repo/features/integration-wire";
import type { LinkSite } from "@repo/features/link-site";
import type { ManagerFace } from "@repo/features/manager-face";
import { providerOf } from "@repo/features/model-label";
import type { ModelProvider } from "@repo/features/models-wire";
import { TASK_STATUS_TONE } from "@repo/features/task-standing-words";
import type { TaskStatus } from "@repo/features/task-wire";
import type { WorkspaceMachine } from "@repo/features/workspace-wire";
import { Equal } from "effect";
import { fileTypeAsset } from "./file-type-look.js";
import { GLYPH, type Glyph, runsOnGlyph } from "./glyph.js";
import type { PictureRef } from "./picture-source.js";
import { STATUS_MARK_SYMBOL } from "./status-mark-model.js";
import type { SwitcherWorkspace } from "./workspace-tile.js";

export const CHIP_MARK = {
  GLYPH: "glyph",
  FACE: "face",
  HARNESS: "harness",
  MANAGER: "manager",
  TILE: "tile",
  PROVIDER: "provider",
  SITE: "site",
  BRAND: "brand",
  AUTOMATION: "automation",
  APP_ICON: "app-icon",
  MACHINE: "machine",
  FILE: "file",
} as const;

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
      readonly app: string;
      readonly icon: PictureRef | undefined;
    }
  | { readonly kind: typeof CHIP_MARK.MACHINE; readonly glyph: Glyph; readonly tone: StatusTone }
  | { readonly kind: typeof CHIP_MARK.FILE; readonly asset: string };

export type ChipMarkOf = (entity: Entity) => ChipMark | undefined;

export interface ChipMarksHeld {
  readonly taskStatus: (taskId: string) => TaskStatus | undefined;
  readonly agentModel: (agentId: string) => string | undefined;
  readonly managerFace: (
    agentId: string,
  ) => { readonly face: ManagerFace; readonly working: boolean } | undefined;
  readonly member: (
    userId: string,
  ) => { readonly name: string; readonly picture: string | undefined } | undefined;
  readonly workspace: (slug: string) => SwitcherWorkspace | undefined;
  readonly machine: (
    machineId: string,
  ) => Pick<WorkspaceMachine, "platform" | "online"> | undefined;
  readonly macAppIcon: (app: string, machine: string | undefined) => PictureRef | undefined;
}

function taskMark(status: TaskStatus | undefined): ChipMark | undefined {
  return status === undefined
    ? undefined
    : { kind: CHIP_MARK.GLYPH, glyph: STATUS_MARK_SYMBOL[status], tone: TASK_STATUS_TONE[status] };
}

function linkMark(link: Extract<Entity, { readonly kind: typeof ENTITY_KIND.LINK }>): ChipMark {
  return "site" in link
    ? { kind: CHIP_MARK.SITE, site: link.site }
    : { kind: CHIP_MARK.PROVIDER, provider: link.provider };
}

export function automationChipMark(
  automation: Pick<AutomationSummary, "trigger" | "lastRun">,
): ChipMark {
  return {
    kind: CHIP_MARK.AUTOMATION,
    firing: firingMark(automation.trigger),
    working: automationRunStanding(automation.lastRun) === AUTOMATION_RUN_STANDING.WORKING,
  };
}

export function machineChipMark(
  machine: Pick<WorkspaceMachine, "platform" | "online">,
): Extract<ChipMark, { readonly kind: typeof CHIP_MARK.MACHINE }> {
  return {
    kind: CHIP_MARK.MACHINE,
    glyph: runsOnGlyph({ cloud: false, platform: machine.platform }),
    tone: machine.online ? STATUS_TONE.COMPLETE : STATUS_TONE.NEUTRAL,
  };
}

export function entityFound(entity: Entity, foundTaskId: string | undefined): Entity {
  return foundTaskId === undefined || !("taskId" in entity)
    ? entity
    : { ...entity, taskId: foundTaskId };
}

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

    case ENTITY_KIND.COMMENT:
      return "mediaId" in entity
        ? { kind: CHIP_MARK.GLYPH, glyph: GLYPH.IMAGE, tone: STATUS_TONE.NEUTRAL }
        : undefined;
    case ENTITY_KIND.LINK:
      return linkMark(entity);
    case ENTITY_KIND.FILE:
      return { kind: CHIP_MARK.FILE, asset: fileTypeAsset(entity.path) };
    case ENTITY_KIND.SERVER:
    case ENTITY_KIND.TOOL:
      return "server" in entity
        ? undefined
        : { kind: CHIP_MARK.PROVIDER, provider: entity.provider };
    case ENTITY_KIND.MACHINE: {
      const machine = held.machine(entity.machineId);

      return machine === undefined ? undefined : machineChipMark(machine);
    }

    case ENTITY_KIND.SLACK_USER:
      return entity.avatar === undefined
        ? { kind: CHIP_MARK.PROVIDER, provider: INTEGRATION_PROVIDER.SLACK }
        : { kind: CHIP_MARK.FACE, name: "", picture: entity.avatar };
    case ENTITY_KIND.SLACK_USERGROUP:
      return { kind: CHIP_MARK.PROVIDER, provider: INTEGRATION_PROVIDER.SLACK };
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

function sameApp(held: ComputerApp | undefined, built: ComputerApp): boolean {
  return held !== undefined && Equal.equals(held, built);
}

function sameApps(
  held: ReadonlyMap<string, ComputerApp>,
  built: ReadonlyMap<string, ComputerApp>,
): boolean {
  return held.size === built.size && [...built].every(([key, app]) => sameApp(held.get(key), app));
}

export function keptComputerApps(held: ComputerApps, built: ComputerApps): ComputerApps {
  const same =
    sameApps(held.byCall, built.byCall) &&
    sameApps(held.bySpelling, built.bySpelling) &&
    held.byMachine.size === built.byMachine.size &&
    [...built.byMachine].every(([machine, apps]) => {
      const was = held.byMachine.get(machine);

      return was !== undefined && sameApps(was, apps);
    });

  return same ? held : built;
}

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
