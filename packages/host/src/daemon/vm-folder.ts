import path from "node:path";
import { Effect } from "effect";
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

function vmFilesOverlap(one: SmolvmPlaces, other: SmolvmPlaces): boolean {
  const within = (inner: string, outer: string) =>
    inner === outer || inner.startsWith(`${outer}${path.sep}`);

  return within(one.vmFiles, other.vmFiles) || within(other.vmFiles, one.vmFiles);
}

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

  const gone =
    places.chosenVmFolder === undefined ? [places.machines, places.cacheDisks] : [places.vmFiles];

  for (const folder of gone) yield* fileSystem.remove(folder, { recursive: true, force: true });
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

  if (!input.deleteOld || vmFilesOverlap(before, next)) return undefined;

  if (!input.vmsStopped) return VMS_NOT_STOPPED;

  return yield* vmFilesRemoved(before).pipe(
    Effect.as(undefined),
    Effect.catch((failure) => Effect.succeed(failure.message)),
  );
});
