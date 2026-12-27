import { deviceAgentsFolder } from "@repo/features/device-agent-wire";
import { removeHostDevice } from "@repo/host/host-device-record";
import { Effect, Exit, Option, Path } from "effect";
import * as FileSystem from "effect/FileSystem";
import { ownedAgents } from "../local-agent-state.js";
import { leaveHostDevice } from "./host-leave.js";

export interface BundledHostUninstallInput {
  readonly stateRoot: string;
  readonly home: string;
  readonly version: string;
  readonly removeAgentFolders: boolean;
  readonly vmsGone: boolean;
  readonly leaves: boolean;
}

const STATE_REMOVAL_TRIES = 3;

const removedIfEmpty = (folder: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    if ((yield* fileSystem.readDirectory(folder)).length > 0) return;
    yield* fileSystem.remove(folder);
  }).pipe(Effect.ignore);

export const uninstallBundledHost = Effect.fnUntraced(function* (input: BundledHostUninstallInput) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const left = input.leaves
    ? Option.some(yield* leaveHostDevice({ stateRoot: input.stateRoot, version: input.version }))
    : Option.none();

  const agents = deviceAgentsFolder(input.home);
  const folders = input.removeAgentFolders ? yield* ownedAgents(input.stateRoot) : [];

  const removals = yield* Effect.forEach(folders, (agentId) =>
    Effect.exit(fileSystem.remove(path.join(agents, agentId), { recursive: true, force: true })),
  );

  if (input.removeAgentFolders) {
    yield* removedIfEmpty(agents);
    yield* removedIfEmpty(path.dirname(agents));
  }

  if (input.vmsGone) {
    yield* fileSystem
      .remove(input.stateRoot, { recursive: true, force: true })
      .pipe(Effect.retry({ times: STATE_REMOVAL_TRIES }));
  } else {
    yield* removeHostDevice(input.stateRoot);
  }

  const stood = removals.find(Exit.isFailure);

  if (stood !== undefined) return yield* Effect.failCause(stood.cause);

  return left;
});
