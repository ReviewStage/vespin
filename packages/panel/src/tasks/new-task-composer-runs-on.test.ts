// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { DEVICE_KIND, DEVICE_SETUP } from "@repo/features/device-agent-wire";
import { FAILURE_REASON, type Failure } from "@repo/features/failure-remedy";
import { type MacOffer, MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  TASK_CREATE_RELATION_KIND,
  type TaskCreateRelation,
  type TaskRunsOnRequest,
} from "@repo/features/task-wire";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { experimentsOn } from "@repo/settings/testing";
import { Effect } from "effect";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, test, vi } from "vitest";
import { useSteadyDoors } from "../steady-door.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { handBeats, handHostReads, handState, heldPreferences } from "../testing/app-state.js";
import {
  editorBundleLanded,
  installEditorLayout,
  pressInComposer,
  typeInComposer,
} from "../testing/composer.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { tasksControl, withNewTaskShown } from "../testing/tasks-control.js";
import { MENTION_MENU_SIDE } from "./mention-picker.js";
import { NewTaskComposer } from "./new-task-composer.js";
import type { NewTaskRelation } from "./new-task-relation.js";
import { MODELS_READ, type ModelsRead } from "./use-agents.js";
import type { NewTaskStart } from "./use-new-task.js";

/**
 * new-task-composer-runs-on.test.ts -- New task's Runs on, with two of the
 * member's devices offered, one offline: the task starts on the device picked,
 * by its id, and the offline one cannot be picked, nor one online but getting
 * ready or not set up, which says so; a last pick that is offline or getting
 * ready as the card opens stays picked and says so, never Cloud; a card takes
 * a device picked in another card; and nothing starts on a last pick of a
 * device before the card's own read of the devices lands, a read that failed
 * saying so with a Retry that reads them again, while a member whose last pick
 * is the cloud is not held, the chip standing on Cloud alone, unless the read
 * failed with no models listed, where an agent on Cloud is held, saying so
 * with Retry, rather than making a task that can't run, though a bare task's
 * refusal is still said over it. The last pick is
 * the account's, where its last Start ran: nothing starts before it is read,
 * and one that failed holds it with Retry; a device picked in this window
 * gives way for good once a Start moves it. A card opened as a sub-task
 * of another names no repository, which it takes from its parent, but draws
 * Runs on as any card does, since a task holds no place to run.
 * Synthetic throughout.
 */

const ACME: Workspace = {
  id: "workspace-acme",
  name: "Acme",
  slug: "acme",
  role: WORKSPACE_ROLE.MEMBER,
  github: { login: "acme", active: true },
  memberCount: 2,
};

const STUDIO = "6f0c1d0e-6b1a-4d43-9a49-2b7b6f1f0a11";
const BUILDER = "0b8e4c1a-2f6d-4f53-8a2e-9d1c7e5b3a40";

const roots: Root[] = [];

/** A card opened as a sub-task of a task in Acme, as New sub-task opens it. */
const SUB_TASK: NewTaskRelation = {
  kind: TASK_CREATE_RELATION_KIND.SUB_TASK_OF,
  task: {
    id: "3c9f1e2a-5b7d-4e8f-9a0b-1c2d3e4f5a6b",
    workspaceId: ACME.id,
    name: "Child tasks",
    repository: "acme/web",
  },
};

beforeAll(() => Effect.runPromise(editorBundleLanded));

beforeEach(() => {
  installScrollIntoView();
  installEditorLayout();
  handState(experimentsOn());
  fakeActPort({});
});

beforeEach(() => handLastPick());

/** The Studio, as a Start names it. */
const ON_STUDIO: TaskRunsOnRequest = { machine: AGENT_MACHINE.DEVICE, deviceId: STUDIO };

/** The account's preferences as the host holds them, its last Start having run where `runsOn` names, none where it names none. */
function handLastPick(runsOn?: TaskRunsOnRequest): void {
  handHostReads({ preferences: heldPreferences(runsOn === undefined ? {} : { runsOn }) });
}

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  vi.restoreAllMocks();
  window.localStorage.clear();
  document.body.innerHTML = "";
});

/** Lets every promise settled so far run its continuations, and every notification TanStack Query queued reach what it draws. */
async function settle(): Promise<void> {
  const ticks = () =>
    act(async () => {
      for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
    });

  await ticks();
  await settleQueries(ticks);
}

/** The member's devices: the Studio, online unless said, and the build host, offline unless said. */
function devicesWith(studioSeenAt = Date.now(), builderSeenAt = 0): readonly MacOffer[] {
  return [
    {
      deviceId: STUDIO,
      name: "Studio",
      providers: [MODEL_PROVIDER.ANTHROPIC],
      kind: DEVICE_KIND.DESKTOP,
      seenAt: studioSeenAt,
    },
    {
      deviceId: BUILDER,
      name: "Build host",
      providers: [MODEL_PROVIDER.ANTHROPIC],
      kind: DEVICE_KIND.HOST,
      seenAt: builderSeenAt,
    },
  ];
}

/** How the card's own reads of the models answer: they land, stay out, or fail, until the test lets them land. */
const READS = {
  LAND: "land",
  HOLD: "hold",
  FAIL: "fail",
} as const;

type Reads = (typeof READS)[keyof typeof READS];

/** What the card is offered: the devices an earlier read listed, none where no read landed, and how its own reads answer, a read that lands listing `reread`, else those devices again. */
interface Offered {
  devices: readonly MacOffer[] | undefined;
  reread?: readonly MacOffer[];
  reads?: Reads;
  /** Why every start is refused; none where each starts. */
  refusal?: Failure;
}

/**
 * The card in Acme offering what `offered` holds, each start's Runs on
 * written down. Note that the card is handed New task through the steady
 * doors, as the tasks tab hands it, so a read listing the same devices
 * hands back the list already standing.
 */
async function mount(offered: Offered = { devices: devicesWith() }, relation?: NewTaskRelation) {
  // The host holds the devices as the hosts read says them no later than the lists carry them, each one's setup among them.
  handBeats(
    Object.fromEntries(
      (offered.devices ?? []).flatMap((device) =>
        device.seenAt === undefined ? [] : [[device.deviceId, Date.now() - device.seenAt]],
      ),
    ),
    {
      hosts: (offered.devices ?? []).flatMap((device) =>
        device.setup === undefined
          ? []
          : [{ id: device.deviceId, name: device.name, setup: device.setup, calledIn: true }],
      ),
    },
  );
  const control = tasksControl();
  let reads = offered.reads ?? READS.LAND;
  let devices = offered.devices;

  let modelsRead: ModelsRead =
    devices === undefined
      ? { state: MODELS_READ.UNREAD, generation: 0 }
      : { state: MODELS_READ.READ, generation: 1 };

  const starts: (TaskRunsOnRequest | undefined)[] = [];

  const named: {
    repository: string | null;
    relations: readonly TaskCreateRelation[] | undefined;
  }[] = [];

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  let asked = 0;

  const readModels = () => {
    asked += 1;
    const generation = modelsRead.generation + 1;

    if (reads === READS.LAND) {
      devices = [...(offered.reread ?? offered.devices ?? [])];
    }

    const state = {
      [READS.LAND]: MODELS_READ.READ,
      [READS.HOLD]: MODELS_READ.READING,
      [READS.FAIL]: MODELS_READ.FAILED,
    }[reads];

    modelsRead = { state, generation };
    draw();
  };

  const preset = relation === undefined ? undefined : { relation };

  function Card() {
    const newTask = useSteadyDoors({
      ...control.newTask,
      workspaces: [ACME],
      workspaceId: ACME.id,
      devices,
      modelsFailed: modelsRead.state === MODELS_READ.FAILED,
      readModels,
      start: (
        _name: string,
        repository: string | null,
        _workspaceId: string | undefined,
        from?: NewTaskStart,
      ) => {
        starts.push(from?.runsOn);
        named.push({ repository, relations: from?.relations });

        return Promise.resolve(offered.refusal);
      },
    });

    return withNewTaskShown(
      { modelsRead },
      createElement(NewTaskComposer, {
        newTask,
        preset,
        workspaceId: ACME.id,
        onLeave: () => undefined,
        listSide: MENTION_MENU_SIDE.ABOVE,
      }),
    );
  }

  const draw = () => root.render(withQueryClient(createElement(Card)));
  act(draw);
  await settle();

  const letReadsLand = () => {
    reads = READS.LAND;
  };

  return { container, starts, named, letReadsLand, reads: () => asked };
}

/** The card's Runs on chip. */
function runsOnChip(container: HTMLElement): HTMLButtonElement {
  return (
    container.querySelector<HTMLButtonElement>('button[aria-label^="Machine"]') ??
    assert.fail("the card draws Runs on")
  );
}

/** The menu's row naming `name`. */
function row(name: string): HTMLElement {
  return (
    [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((option) =>
      option.textContent?.includes(name),
    ) ?? assert.fail(`Machine lists ${name}`)
  );
}

test("a task starts on the device Runs on picked, by its id, and an offline device is listed but not picked", async () => {
  const { container, starts } = await mount();

  const chip = () =>
    container.querySelector<HTMLButtonElement>('button[aria-label^="Machine"]') ??
    assert.fail("the card draws Runs on");

  act(() => chip().click());
  await settle();
  assert.equal(row("Build host").getAttribute("aria-disabled"), "true");
  act(() => row("Studio").click());
  await settle();
  // ⌘Return on the empty box: a bare task, which carries where its agents run as any start does.
  pressInComposer(container, "Enter", { metaKey: true });
  await settle();

  assert.equal(chip().getAttribute("aria-label"), "Machine: Studio");
  assert.deepEqual(starts, [{ machine: AGENT_MACHINE.DEVICE, deviceId: STUDIO }]);
});

test("a device online but still getting ready, or that couldn't set up, is listed saying so and not picked", async () => {
  const [studio, builder] = devicesWith(Date.now(), Date.now());
  assert.ok(studio !== undefined && builder !== undefined);

  const { container } = await mount({
    devices: [
      { ...studio, setup: DEVICE_SETUP.PREPARING },
      {
        ...builder,
        setup: DEVICE_SETUP.FAILED,
        setupFailure: "the sandbox image couldn't be downloaded",
      },
    ],
  });

  act(() => container.querySelector<HTMLButtonElement>('button[aria-label^="Machine"]')?.click());
  await settle();

  assert.deepEqual(
    [row("Studio"), row("Build host")].map((each) => [
      each.getAttribute("aria-disabled"),
      each.querySelector('[role="img"]')?.getAttribute("aria-label"),
    ]),
    [
      ["true", "Setting up"],
      ["true", "Failed"],
    ],
  );
});

test.each([
  { standing: "offline", studio: { seenAt: 0 }, chip: "Machine: Studio · Offline" },
  {
    standing: "getting ready",
    studio: { setup: DEVICE_SETUP.PREPARING },
    chip: "Machine: Studio · Setting up",
  },
])(
  "a last pick $standing as the card opens stays picked and says so, and the task starts on it, never in the cloud",
  async ({ studio, chip: label }) => {
    handLastPick(ON_STUDIO);
    const [online, builder] = devicesWith();
    assert.ok(online !== undefined && builder !== undefined);
    const { container, starts } = await mount({ devices: [{ ...online, ...studio }, builder] });

    const chip =
      container.querySelector<HTMLButtonElement>('button[aria-label^="Machine"]') ??
      assert.fail("the card draws Runs on");

    assert.equal(chip.getAttribute("aria-label"), label);
    pressInComposer(container, "Enter", { metaKey: true });
    await settle();

    assert.deepEqual(starts, [{ machine: AGENT_MACHINE.DEVICE, deviceId: STUDIO }]);
  },
);

test("a device picked in another card reaches this one", async () => {
  handLastPick(ON_STUDIO);
  const offered = { devices: devicesWith(0, Date.now()) };
  const welcome = await mount(offered);
  const dialog = await mount(offered);
  act(() =>
    dialog.container.querySelector<HTMLButtonElement>('button[aria-label^="Machine"]')?.click(),
  );
  await settle();
  act(() => row("Build host").click());
  await settle();
  pressInComposer(welcome.container, "Enter", { metaKey: true });
  await settle();

  assert.deepEqual(welcome.starts, [{ machine: AGENT_MACHINE.DEVICE, deviceId: BUILDER }]);
});

test("nothing starts before the card's own read of the devices lands, and one that failed says so, with a Retry that reads them again", async () => {
  handLastPick(ON_STUDIO);
  // A list read before the card opened, here one with no device, is no read of the card's own.
  const reading = await mount({ devices: [], reads: READS.HOLD });
  pressInComposer(reading.container, "Enter", { metaKey: true });
  await settle();
  assert.deepEqual(reading.starts, []);

  const failed = await mount({ devices: [], reread: devicesWith(), reads: READS.FAIL });
  pressInComposer(failed.container, "Enter", { metaKey: true });
  await settle();
  assert.deepEqual(failed.starts, []);
  assert.match(
    failed.container.textContent ?? "",
    /Couldn't load the models and devices this task can run on/,
  );

  const retry =
    [...failed.container.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent === "Retry",
    ) ?? assert.fail("the card offers Retry");

  failed.letReadsLand();
  act(() => retry.click());
  await settle();
  pressInComposer(failed.container, "Enter", { metaKey: true });
  await settle();

  assert.deepEqual(failed.starts, [{ machine: AGENT_MACHINE.DEVICE, deviceId: STUDIO }]);
});

test("nothing starts before the account's last pick is read, and the task starts on it once it lands", async () => {
  handState(experimentsOn());
  const held = handHostReads({});
  const { container, starts } = await mount();
  pressInComposer(container, "Enter", { metaKey: true });
  await settle();
  assert.deepEqual(starts, []);

  act(() => held.deliverPreferences(heldPreferences({ runsOn: ON_STUDIO })));
  await settle();
  pressInComposer(container, "Enter", { metaKey: true });
  await settle();

  assert.deepEqual(starts, [ON_STUDIO]);
});

test("a device picked in this window gives way for good once the account's last Start runs elsewhere", async () => {
  const held = handHostReads({ preferences: heldPreferences({ runsOn: ON_STUDIO }) });
  const { container } = await mount({ devices: devicesWith(Date.now(), Date.now()) });

  // Two picks in this window, so the one standing is no longer the first object laid in the cache.
  for (const name of ["Cloud", "Build host"]) {
    act(() => runsOnChip(container).click());
    await settle();
    act(() => row(name).click());
    await settle();
  }

  assert.equal(runsOnChip(container).getAttribute("aria-label"), "Machine: Build host");

  act(() =>
    held.deliverPreferences(heldPreferences({ runsOn: { machine: AGENT_MACHINE.VERCEL } })),
  );
  await settle();
  assert.equal(runsOnChip(container).getAttribute("aria-label"), "Machine: Cloud");

  // A Start back on the Studio is newer than the pick made over it, which must not come back.
  act(() => held.deliverPreferences(heldPreferences({ runsOn: ON_STUDIO })));
  await settle();

  assert.equal(runsOnChip(container).getAttribute("aria-label"), "Machine: Studio");
});

test("a read of the account's last pick that failed holds the start, saying so, with a Retry that reads it again", async () => {
  handState(experimentsOn());
  const held = handHostReads({ preferences: { failed: true } });
  const { container, starts } = await mount();
  pressInComposer(container, "Enter", { metaKey: true });
  await settle();

  assert.deepEqual(starts, []);
  assert.match(container.textContent ?? "", /Couldn't read where you last ran an agent/);

  const retry =
    [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent === "Retry",
    ) ?? assert.fail("the card offers Retry");

  act(() => retry.click());
  act(() => held.deliverPreferences(heldPreferences({ runsOn: ON_STUDIO })));
  await settle();
  pressInComposer(container, "Enter", { metaKey: true });
  await settle();

  assert.deepEqual(starts, [ON_STUDIO]);
});

test("a member whose last pick is the cloud, as every member's with no device is, starts while the card's read of the devices is still out", async () => {
  const { container, starts } = await mount({ devices: undefined, reads: READS.HOLD });
  assert.equal(runsOnChip(container).getAttribute("aria-label"), "Machine: Cloud");
  pressInComposer(container, "Enter", { metaKey: true });
  await settle();

  assert.deepEqual(starts, [{ machine: AGENT_MACHINE.VERCEL }]);
});

test("an agent on Cloud is held where the models' read failed with none listed, saying so, with a Retry that reads them again", async () => {
  const { container, starts, letReadsLand } = await mount({
    devices: undefined,
    reads: READS.FAIL,
  });

  typeInComposer(container, "Fix the login page");
  await settle();
  pressInComposer(container, "Enter");
  await settle();
  assert.deepEqual(starts, []);
  assert.match(
    container.textContent ?? "",
    /Couldn't load the models and devices this task can run on/,
  );

  const retry =
    [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent === "Retry",
    ) ?? assert.fail("the card offers Retry");

  letReadsLand();
  act(() => retry.click());
  await settle();
  pressInComposer(container, "Enter");
  await settle();

  assert.deepEqual(starts, [{ machine: AGENT_MACHINE.VERCEL }]);
});

test("a bare task refused while the models' read stands failed says why it was refused, over the read's note", async () => {
  const { container, starts } = await mount({
    devices: undefined,
    reads: READS.FAIL,
    refusal: { reason: FAILURE_REASON.OTHER, text: "The task service is unavailable." },
  });

  pressInComposer(container, "Enter", { metaKey: true });
  await settle();

  assert.deepEqual(starts, [{ machine: AGENT_MACHINE.VERCEL }]);
  assert.match(container.textContent ?? "", /The task service is unavailable/);
});

test("a sub-task's card names no repository and starts on the device Runs on picked, as any card does", async () => {
  const { container, starts, named } = await mount({ devices: devicesWith() }, SUB_TASK);
  act(() => runsOnChip(container).click());
  await settle();
  act(() => row("Studio").click());
  await settle();
  // ⌘Return on the empty box: a bare sub-task, which carries what any sub-task's start does.
  pressInComposer(container, "Enter", { metaKey: true });
  await settle();

  assert.deepEqual(starts, [{ machine: AGENT_MACHINE.DEVICE, deviceId: STUDIO }]);
  assert.deepEqual(named, [
    { repository: null, relations: [{ kind: "sub-task-of", taskId: SUB_TASK.task.id }] },
  ]);
});
