import path from "node:path";
import { Effect, Option } from "effect";
import * as FileSystem from "effect/FileSystem";
import { hostVmsBootProofForgotten } from "./host-vms.js";
import {
  chosenVmFolderRead,
  type SmolvmPlaces,
  smolvmPlaces,
  smolvmPlacesRead,
} from "./smolvm-serve.js";

const PARTIAL = ".partial";

const VMS_NOT_STOPPED = "its VMs did not stop, so their files were kept";

const UNRESOLVED = "its folder could not be read, so its files were kept";

const vmFilesResolved = Effect.fnUntraced(function* (places: SmolvmPlaces) {
  const fileSystem = yield* FileSystem.FileSystem;

  const holder = yield* fileSystem.realPath(path.dirname(places.vmFiles));

  return path.join(holder, path.basename(places.vmFiles));
});

const vmFilesOverlap = Effect.fnUntraced(function* (one: SmolvmPlaces, other: SmolvmPlaces) {
  const [first, second] = yield* Effect.all([vmFilesResolved(one), vmFilesResolved(other)]);

  const within = (inner: string, outer: string) =>
    inner === outer || inner.startsWith(`${outer}${path.sep}`);

  return within(first, second) || within(second, first);
});

const chosenVmFolderWritten = Effect.fnUntraced(function* (
  places: SmolvmPlaces,
  folder: string | undefined,
) {
  const fileSystem = yield* FileSystem.FileSystem;

  if (folder === undefined) return yield* fileSystem.remove(places.vmFolderRecord, { force: true });
  yield* fileSystem.makeDirectory(places.state, { recursive: true });
  const written = `${places.vmFolderRecord}${PARTIAL}`;
  yield* fileSystem.writeFileString(written, `${folder}\n`);
  yield* fileSystem.rename(written, places.vmFolderRecord);
});

const vmFilesRemoved = Effect.fnUntraced(function* (places: SmolvmPlaces) {
  const fileSystem = yield* FileSystem.FileSystem;

  for (const folder of [places.machines, places.cacheDisks])
    yield* fileSystem.remove(folder, { recursive: true, force: true });
});

export const vmFilesKept = Effect.fnUntraced(function* (stateRoot: string) {
  const chosen = yield* chosenVmFolderRead(stateRoot);

  return { folder: chosen ?? smolvmPlaces(stateRoot).state, chosen: chosen !== undefined };
});

export const vmFilesMoved = Effect.fnUntraced(function* (input: {
  readonly stateRoot: string;
  readonly folder: string | undefined;
  readonly deleteOld: boolean;
  readonly vmsStopped: boolean;
}) {
  const before = yield* smolvmPlacesRead(input.stateRoot);
  const next = smolvmPlaces(input.stateRoot, input.folder);
  yield* chosenVmFolderWritten(next, input.folder);
  yield* Effect.ignore(hostVmsBootProofForgotten(input.stateRoot));

  if (!input.deleteOld) return undefined;

  const overlap = yield* vmFilesOverlap(before, next).pipe(Effect.option);

  if (Option.isNone(overlap)) return UNRESOLVED;

  if (overlap.value) return undefined;

  if (!input.vmsStopped) return VMS_NOT_STOPPED;

  return yield* vmFilesRemoved(before).pipe(
    Effect.as(undefined),
    Effect.catch((failure) => Effect.succeed(failure.message)),
  );
});
