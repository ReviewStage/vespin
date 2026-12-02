import { isKeepAwake, KEEP_AWAKE_DEFAULT, type KeepAwake } from "@repo/settings";
import { Duration, Effect, Option, Path, Schema, Stream } from "effect";
import * as FileSystem from "effect/FileSystem";
import { folderMoves } from "./folder-moves.js";

const KEEP_AWAKE_FILE = "keep-awake.json";

const RECORD_SETTLE = Duration.millis(250);

const KeepAwakeRecordSchema = Schema.Struct({ keepAwake: Schema.String });

const decodeRecord = Schema.decodeUnknownOption(Schema.fromJsonString(KeepAwakeRecordSchema));
const encodeRecord = Schema.encodeSync(Schema.fromJsonString(KeepAwakeRecordSchema));

export const readKeepAwake = Effect.fnUntraced(function* (stateRoot: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const text = yield* fileSystem
    .readFileString(path.join(stateRoot, KEEP_AWAKE_FILE))
    .pipe(Effect.orElseSucceed(() => ""));

  return Option.match(decodeRecord(text), {
    onNone: () => KEEP_AWAKE_DEFAULT,
    onSome: ({ keepAwake }): KeepAwake => (isKeepAwake(keepAwake) ? keepAwake : KEEP_AWAKE_DEFAULT),
  });
});

export const handKeepAwake = Effect.fnUntraced(function* (stateRoot: string, choice: KeepAwake) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  if (!(yield* fileSystem.exists(stateRoot))) return;
  const file = path.join(stateRoot, KEEP_AWAKE_FILE);
  const kept = yield* fileSystem.readFileString(file).pipe(Effect.orElseSucceed(() => ""));

  if (Option.exists(decodeRecord(kept), (record) => record.keepAwake === choice)) return;
  const written = `${file}.writing`;
  yield* fileSystem.writeFileString(written, `${encodeRecord({ keepAwake: choice })}\n`);
  yield* fileSystem.rename(written, file);
});

export const keepAwakeChoices = (
  stateRoot: string,
): Stream.Stream<KeepAwake, never, FileSystem.FileSystem | Path.Path> =>
  Stream.merge(folderMoves(stateRoot), Stream.succeed(undefined)).pipe(
    Stream.debounce(RECORD_SETTLE),
    Stream.mapEffect(() => readKeepAwake(stateRoot)),
    Stream.changes,
  );
