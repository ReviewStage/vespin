import { DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { ENTITY_KIND, type Entity } from "@repo/features/entity-kind";
import { TASK_STATUS } from "@repo/features/task-wire";
import { act, createElement, Fragment, useContext } from "react";
import { create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type ChipMark, type ChipMarksHeld, chipMarkOf } from "./chip-mark-model.js";
import {
  ChipMarkProvider,
  ChipMarksContext,
  useChipMark,
  useChipMarkOf,
} from "./chip-marks-held.js";

const RELAY = { id: "workspace-1", name: "Relay", photo: undefined };

const HELD: ChipMarksHeld = {
  taskStatus: () => TASK_STATUS.TODO,
  agentModel: () => undefined,
  managerFace: () => undefined,
  member: () => ({ name: "Ada", picture: undefined }),
  workspace: () => ({ ...RELAY }),
  machine: () => ({ platform: DEVICE_PLATFORM.DARWIN, online: false }),
  macAppIcon: () => undefined,
};

const TASK: Entity = { kind: ENTITY_KIND.PLAN, taskId: "task-1" };

const PERSON: Entity = { kind: ENTITY_KIND.PERSON, userId: "ada" };

const WORKSPACE: Entity = { kind: ENTITY_KIND.WORKSPACE, workspace: "relay" };

const MACHINE: Entity = { kind: ENTITY_KIND.MACHINE, machineId: "machine-1" };

const MAC_APP: Entity = { kind: ENTITY_KIND.MAC_APP, app: "Safari" };

const ENTITIES = [TASK, PERSON, WORKSPACE, MACHINE, MAC_APP];

let renders: Map<string, number>;

let drawn: Map<Entity, ChipMark | undefined>;

function rendered(name: string): void {
  renders.set(name, (renders.get(name) ?? 0) + 1);
}

function Bystander() {
  rendered("bystander");

  return null;
}

function ContextReader() {
  useContext(ChipMarksContext);
  rendered("context");

  return null;
}

function Chip({ entity }: { readonly entity: Entity }) {
  drawn.set(entity, useChipMark({ ...entity }));
  rendered(entity.kind);

  return null;
}

const CHILDREN = createElement(
  Fragment,
  null,
  createElement(Bystander),
  createElement(ContextReader),
  ...ENTITIES.map((entity) => createElement(Chip, { key: entity.kind, entity })),
);

function marked(held: ChipMarksHeld, children = CHILDREN) {
  return createElement(ChipMarkProvider, {
    markOf: (entity) => chipMarkOf(entity, held),
    children,
  });
}

let root: ReactTestRenderer | undefined;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  renders = new Map();
  drawn = new Map();
});

afterEach(() => {
  act(() => root?.unmount());
  vi.unstubAllGlobals();
});

it.each<[string, Entity, Partial<ChipMarksHeld>]>([
  ["a task's status", TASK, { taskStatus: () => TASK_STATUS.DONE }],
  ["a member", PERSON, { member: () => ({ name: "Ada", picture: "https://ada.test/new.png" }) }],
  ["a workspace", WORKSPACE, { workspace: () => ({ ...RELAY, name: "Relay Two" }) }],
  [
    "a workspace's photo",
    WORKSPACE,
    { workspace: () => ({ ...RELAY, photo: "data:image/png;base64,AA" }) },
  ],
  ["a machine", MACHINE, { machine: () => ({ platform: DEVICE_PLATFORM.DARWIN, online: true }) }],
  ["an app's icon", MAC_APP, { macAppIcon: () => "data:image/png;base64,AA" }],
])("moving %s draws its chip alone and keeps the Context value", (_name, moved, change) => {
  act(() => {
    root = create(marked(HELD));
  });

  const once = new Map(
    ["bystander", "context", ...ENTITIES.map(({ kind }) => kind)].map((name) => [name, 1]),
  );

  expect(renders).toEqual(once);

  act(() => root?.update(marked({ ...HELD })));
  expect(renders).toEqual(once);

  act(() => root?.update(marked({ ...HELD, ...change })));
  expect(renders).toEqual(once.set(moved.kind, 2));
  expect(drawn.get(moved)).toEqual(chipMarkOf(moved, { ...HELD, ...change }));
});

it("carries a move through a provider that adds to the marks around it", () => {
  function Nested() {
    const markOf = useChipMarkOf();

    return createElement(ChipMarkProvider, {
      markOf: (entity) => (entity.kind === ENTITY_KIND.MACHINE ? undefined : markOf(entity)),
      children: CHILDREN,
    });
  }

  const nested = createElement(Nested);

  act(() => {
    root = create(marked(HELD, nested));
  });

  const moved = { ...HELD, taskStatus: () => TASK_STATUS.DONE };

  act(() => root?.update(marked(moved, nested)));

  expect(drawn.get(TASK)).toEqual(chipMarkOf(TASK, moved));
  expect(drawn.get(MACHINE)).toBeUndefined();
  expect(renders.get("context")).toBe(1);
  expect(renders.get("bystander")).toBe(1);
});

it("redraws a mark whose picture is built anew on every lookup only when the picture moves", () => {
  const withIcon = (pictureId: string): ChipMarksHeld => ({
    ...HELD,
    macAppIcon: () => ({ pictureId, peek: () => undefined }),
  });

  act(() => {
    root = create(marked(withIcon("icon-1")));
  });
  expect(drawn.get(MAC_APP)).toMatchObject({ icon: { pictureId: "icon-1" } });

  act(() => root?.update(marked({ ...withIcon("icon-1"), taskStatus: () => TASK_STATUS.DONE })));
  expect(renders.get(TASK.kind)).toBe(2);
  expect(renders.get(MAC_APP.kind)).toBe(1);

  act(() => root?.update(marked(withIcon("icon-2"))));
  expect(drawn.get(MAC_APP)).toMatchObject({ icon: { pictureId: "icon-2" } });
  expect(renders.get(MAC_APP.kind)).toBe(2);
});
