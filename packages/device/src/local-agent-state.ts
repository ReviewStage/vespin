import { folderMoves } from "@repo/host/folder-moves";
import { Clock, Effect, Option, Path, Schema, Stream } from "effect";
import * as FileSystem from "effect/FileSystem";

const OWNED_FOLDER = "owned-agents";

const RUNNER_GROUPS_FOLDER = "runner-groups";

const runnerGroupSchema = Schema.Struct({
  group: Schema.Int.check(Schema.isGreaterThan(1)),
  startedAt: Schema.Number,
});

type RunnerGroup = typeof runnerGroupSchema.Type;

interface KeptRunnerGroups {
  readonly groups: readonly RunnerGroup[];
  readonly unread: number;
}

const runnerGroupJson = Schema.fromJsonString(runnerGroupSchema);
const decodeRunnerGroup = Schema.decodeUnknownOption(runnerGroupJson);
const encodeRunnerGroup = Schema.encodeEffect(runnerGroupJson);

export const keepOwnedAgent = (stateRoot: string, agentId: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const owned = path.join(stateRoot, OWNED_FOLDER);
    yield* fileSystem.makeDirectory(owned, { recursive: true, mode: 0o700 });
    yield* fileSystem.writeFileString(path.join(owned, agentId), "");
  }).pipe(Effect.ignore);

export const ownedAgentsMoves = (stateRoot: string) =>
  Stream.unwrap(Effect.map(Path.Path, (path) => folderMoves(path.join(stateRoot, OWNED_FOLDER))));

export const ownedAgents = (stateRoot: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;

    return yield* fileSystem.readDirectory(path.join(stateRoot, OWNED_FOLDER));
  }).pipe(Effect.orElseSucceed((): readonly string[] => []));

export const forgetOwnedAgent = (stateRoot: string, agentId: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fileSystem.remove(path.join(stateRoot, OWNED_FOLDER, agentId), { force: true });
  }).pipe(Effect.ignore);

export const keepRunnerGroup = (stateRoot: string, agentId: string, group: number) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const startedAt = yield* Clock.currentTimeMillis;
    const folder = path.join(stateRoot, RUNNER_GROUPS_FOLDER);
    yield* fileSystem.makeDirectory(folder, { recursive: true, mode: 0o700 });
    const text = yield* encodeRunnerGroup({ group, startedAt });
    yield* fileSystem.writeFileString(path.join(folder, agentId), text);
  });

export const forgetRunnerGroup = (stateRoot: string, agentId: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fileSystem.remove(path.join(stateRoot, RUNNER_GROUPS_FOLDER, agentId), {
      force: true,
    });
  }).pipe(Effect.ignore);

export const keptRunnerGroups = (stateRoot: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const folder = path.join(stateRoot, RUNNER_GROUPS_FOLDER);
    const agents = yield* fileSystem.readDirectory(folder);
    const groups: RunnerGroup[] = [];
    let unread = 0;

    for (const agentId of agents) {
      const text = yield* Effect.option(fileSystem.readFileString(path.join(folder, agentId)));
      const read = Option.flatMap(text, decodeRunnerGroup);

      if (Option.isSome(read)) groups.push(read.value);
      else unread += 1;
    }

    return { groups, unread };
  }).pipe(Effect.orElseSucceed((): KeptRunnerGroups => ({ groups: [], unread: 0 })));

export const forgetRunnerGroups = (stateRoot: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fileSystem.remove(path.join(stateRoot, RUNNER_GROUPS_FOLDER), {
      recursive: true,
      force: true,
    });
  }).pipe(Effect.ignore);
