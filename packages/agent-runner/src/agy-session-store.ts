import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import { Data, Effect, Schema } from "effect";
import { detailOf } from "./launch-loop.js";
import { AGY_FOLDER } from "./pins.js";
import { RUNNER_TRANSCRIPTS } from "./protocol.js";
import type { transcriptStore } from "./transcripts.js";

type TranscriptStore = Pick<ReturnType<typeof transcriptStore>, "append" | "delete" | "load">;

interface AgyCheckpoint {
  readonly session: string;
  readonly version: string;
}

const PART_CHARS = 2 * 1024 * 1024;

const PartSchema = Schema.Struct({
  type: Schema.Literal("base64"),
  part: Schema.Int,
  parts: Schema.Int,
  data: Schema.String,
});

type Part = typeof PartSchema.Type;

const FilesSchema = Schema.fromJsonString(Schema.Record(Schema.String, Schema.String));

const decodeParts = Schema.decodeUnknownSync(Schema.Array(PartSchema));
const decodeFiles = Schema.decodeUnknownSync(FilesSchema);

const zipped = promisify(gzip);
const unzipped = promisify(gunzip);

export class AgySessionUnkept extends Data.TaggedError("AgySessionUnkept")<{
  readonly detail: string;
}> {}

const unkept = (cause: unknown) => new AgySessionUnkept({ detail: detailOf(cause) });

const keyOf = (version: string) => ({
  projectKey: RUNNER_TRANSCRIPTS.AGY_PROJECT,
  sessionId: version,
});

const sessionFolder = (home: string) => join(home, AGY_FOLDER.IN_HOME);

function isOfSession(path: string, session: string): boolean {
  const [folder, name, ...rest] = path.split("/");

  return (
    AGY_FOLDER.SESSIONS.some((each) => each === folder) &&
    (name === session || name?.startsWith(`${session}.`) === true) &&
    rest.every((segment) => segment !== "" && segment !== "." && segment !== "..")
  );
}

export const readAgySession = Effect.fn("agent-runner/gemini/readAgySession")(function* (
  home: string,
  session: string,
) {
  return yield* Effect.tryPromise({
    try: async () => {
      const root = sessionFolder(home);
      const files: Record<string, string> = {};

      for (const folder of AGY_FOLDER.SESSIONS) {
        const entries = await readdir(join(root, folder), { recursive: true, withFileTypes: true });

        for (const entry of entries) {
          const path = relative(root, join(entry.parentPath, entry.name));

          if (!entry.isFile() || !isOfSession(path, session)) continue;
          files[path] = (await readFile(join(root, path))).toString("base64");
        }
      }

      const whole = AGY_FOLDER.SESSIONS.every((folder) =>
        Object.keys(files).some((path) => path.startsWith(`${folder}/`)),
      );

      if (!whole) throw new Error("agy kept no whole conversation");

      return files;
    },
    catch: unkept,
  });
});

export const saveAgySession = Effect.fn("agent-runner/gemini/saveAgySession")(function* (
  store: TranscriptStore,
  version: string,
  files: Readonly<Record<string, string>>,
) {
  yield* Effect.tryPromise({
    try: async () => {
      const text = (await zipped(JSON.stringify(files))).toString("base64");
      const parts = Math.ceil(text.length / PART_CHARS);
      await store.delete(keyOf(version));

      for (let part = 0; part < parts; part += 1) {
        const data = text.slice(part * PART_CHARS, (part + 1) * PART_CHARS);
        const entry: Part = { type: "base64", part, parts, data };
        await store.append(keyOf(version), [entry]);
      }
    },
    catch: unkept,
  });
});

export const restoreAgySession = Effect.fn("agent-runner/gemini/restoreAgySession")(function* (
  store: TranscriptStore,
  checkpoint: AgyCheckpoint,
  home: string,
) {
  yield* Effect.tryPromise({
    try: async () => {
      const held = decodeParts((await store.load(keyOf(checkpoint.version))) ?? []);

      if (
        held.length === 0 ||
        held.some(({ part, parts }, at) => part !== at || parts !== held.length)
      ) {
        throw new Error("the saved conversation is not whole");
      }

      const text = held.map(({ data }) => data).join("");
      const files = decodeFiles((await unzipped(Buffer.from(text, "base64"))).toString("utf8"));
      const root = sessionFolder(home);

      if (!Object.keys(files).every((path) => isOfSession(path, checkpoint.session))) {
        throw new Error("the saved conversation names a file outside its own");
      }

      for (const folder of AGY_FOLDER.SESSIONS) {
        await mkdir(join(root, folder), { recursive: true, mode: 0o700 });

        for (const name of await readdir(join(root, folder))) {
          const path = join(folder, name);

          if (isOfSession(path, checkpoint.session)) {
            await rm(join(root, path), { recursive: true });
          }
        }
      }

      for (const [path, contents] of Object.entries(files)) {
        const to = join(root, path);
        await mkdir(dirname(to), { recursive: true, mode: 0o700 });
        await writeFile(to, Buffer.from(contents, "base64"), { mode: 0o600 });
      }
    },
    catch: unkept,
  });
});
