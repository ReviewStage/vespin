import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { temporaryDirectory } from "@repo/wire/testing";
import { afterEach, assert, it, vi } from "vitest";
import {
  claimedPendingOf,
  claimedRun,
  KEPT_RUN_ACTIONS,
  RUN_ACTION_LOG,
  runProcess,
} from "./run-action-log.js";

const ACTION = "8b3c7a1e-2f4d-4c6b-9e0a-1d2f3a4b5c6d";

const DEV_SERVER = "sleep 300 & echo $!; sleep 300 & echo $!; wait";

const CHILDREN = 2;

const SETTLED = { timeout: 5_000, interval: 50 } as const;

interface Started {
  wrapper?: ChildProcess;
  children: number[];
}

const started: Started = { children: [] };

afterEach(() => {
  started.wrapper?.kill("SIGKILL");

  for (const pid of started.children) {
    if (alive(pid)) process.kill(pid, "SIGKILL");
  }

  Object.assign(started, { wrapper: undefined, children: [] });
});

function alive(pid: number): boolean {
  const stat = `/proc/${pid}/stat`;

  if (!existsSync(stat)) return false;

  return readFileSync(stat, "utf8").split(") ")[1]?.startsWith("Z") === false;
}

function placedIn(root: string, args: readonly string[]): string[] {
  return args.map((arg) =>
    arg
      .replaceAll(RUN_ACTION_LOG.ROOT, `${root}/runs`)
      .replaceAll(KEPT_RUN_ACTIONS, `${root}/kept`),
  );
}

function childrenIn(log: string): number[] {
  if (!existsSync(log)) return [];

  return readFileSync(log, "utf8")
    .split("\n")
    .filter((line) => /^\d+$/u.test(line))
    .map(Number);
}

it("a stopped run action ends its dev server's children, not only its wrapper", async (t) => {
  const root = await temporaryDirectory(t, "run-actions-");

  const ask = runProcess({
    actionId: ACTION,
    label: "Dev server",
    command: DEV_SERVER,
    cwd: root,
    environment: {},
  });

  const args = placedIn(root, ask.args);
  const folder = `${root}/runs/${ACTION}`;
  mkdirSync(folder, { recursive: true });
  started.wrapper = spawn(ask.command, args, { stdio: "ignore" });

  const children = await vi.waitFor(() => {
    const listed = childrenIn(`${folder}/${RUN_ACTION_LOG.FILE.LOG}`);
    assert.equal(listed.length, CHILDREN);

    return listed;
  }, SETTLED);

  started.children = children;

  started.wrapper.kill("SIGTERM");

  await vi.waitFor(() => {
    assert.deepEqual(
      children.filter((pid) => alive(pid)),
      [],
    );
  }, SETTLED);
});

it("a run action whose start was cut off before its command was kept is claimed as ended, to start again", async (t) => {
  const root = await temporaryDirectory(t, "run-actions-");
  const folder = `${root}/runs/${ACTION}`;
  mkdirSync(folder, { recursive: true });
  writeFileSync(`${folder}/${RUN_ACTION_LOG.FILE.TITLE}`, "Dev server");
  writeFileSync(`${folder}/${RUN_ACTION_LOG.FILE.STARTED}`, "1");

  const ask = claimedRun(ACTION);
  const ran = spawnSync(ask.command, placedIn(root, ask.args), { encoding: "utf8" });

  assert.deepEqual(
    claimedPendingOf({ exitCode: ran.status ?? 1, stdout: ran.stdout, stderr: ran.stderr }),
    { running: false },
  );
});
