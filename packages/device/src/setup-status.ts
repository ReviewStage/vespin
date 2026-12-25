import { Effect, Option, Path, Schema } from "effect";
import * as FileSystem from "effect/FileSystem";

export const SETUP_STEP = {
  SETTING_UP: "setting_up",
  FAILED: "failed",
  READY: "ready",
} as const;

export type SetupStep = (typeof SETUP_STEP)[keyof typeof SETUP_STEP];

const STATUS_FILE = "setup-status.json";

const setupStatusSchema = Schema.Struct({
  step: Schema.Literals(Object.values(SETUP_STEP)),
  failure: Schema.optionalKey(Schema.String),
  at: Schema.Number,
});

export type SetupStatus = typeof setupStatusSchema.Type;

const setupStatusJson = Schema.fromJsonString(setupStatusSchema);
const decodeSetupStatus = Schema.decodeUnknownOption(setupStatusJson);
const encodeSetupStatus = Schema.encodeEffect(setupStatusJson);

export const keepSetupStatus = (stateRoot: string, status: SetupStatus) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fileSystem.makeDirectory(stateRoot, { recursive: true, mode: 0o700 });
    yield* fileSystem.writeFileString(
      path.join(stateRoot, STATUS_FILE),
      yield* encodeSetupStatus(status),
    );
  }).pipe(Effect.ignore);

export const readSetupStatus = (stateRoot: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const text = yield* fileSystem.readFileString(path.join(stateRoot, STATUS_FILE));

    return decodeSetupStatus(text);
  }).pipe(Effect.orElseSucceed(() => Option.none<SetupStatus>()));
