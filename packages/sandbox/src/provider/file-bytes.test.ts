import { spawn } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { it } from "@effect/vitest";
import { temporaryDirectory } from "@repo/wire/testing";
import { type CommandResult, defineProvider, type RunCommandOptions } from "computesdk";
import { Effect, Exit } from "effect";
import { expect, type TestContext } from "vitest";
import { computeSandbox } from "../compute-sandbox.js";
import { SandboxUnavailable } from "../vocabulary.js";

const CREATE_ASK = {
  label: "file-bytes-fixture",
  from: { blank: true },
  tags: {},
  env: {},
} as const;

const BOX_ID = "local-box";

const SECRET_TOKEN = "ghp_secretFixtureToken0123456789abcdef";

const SKILL_BATCH_COUNT = 654;

const PROVIDER_STDOUT_CAP = 1_048_576;

const patternedBytes = (length: number) =>
  Uint8Array.from({ length }, (_value, index) => (index * 31 + (index >> 8)) % 256);

interface RecordedCalls {
  readonly writes: string[];
  readonly writeModes: number[];
  readonly commands: string[];
}

interface LocalProviderOptions {
  readonly failCommand?: boolean;
  readonly failUploadAfterWrite?: boolean;
  readonly envOverride?: Readonly<Record<string, string>>;
  readonly stdoutCap?: number;
}

function runLocalCommand(
  cwd: string,
  command: string,
  options: RunCommandOptions | undefined,
  envOverride: Readonly<Record<string, string>> | undefined,
): Promise<CommandResult> {
  return new Promise<CommandResult>((resolveResult) => {
    const ran = spawn("sh", ["-c", command], {
      cwd: options?.cwd ?? cwd,
      env: { PATH: process.env.PATH, ...envOverride, ...options?.env },
      ...(options?.timeout === undefined ? undefined : { timeout: options.timeout }),
    });

    const written = { stdout: "", stderr: "" };
    ran.stdout.setEncoding("utf8").on("data", (chunk: string) => (written.stdout += chunk));
    ran.stderr.setEncoding("utf8").on("data", (chunk: string) => (written.stderr += chunk));
    ran.on("close", (code) => resolveResult({ ...written, exitCode: code ?? 1, durationMs: 0 }));
  });
}

function localProvider(root: string, recorded: RecordedCalls, options: LocalProviderOptions = {}) {
  const createdAt = new Date("2026-12-14T00:00:00.000Z");

  const resolvedOf = (path: string) => (path.startsWith("/") ? path : resolve(root, path));

  return defineProvider({
    name: "local-test",
    methods: {
      instances: {
        create: async () => ({ instance: {}, instanceId: BOX_ID }),
        getById: async (_config, id) =>
          id === BOX_ID ? { instance: {}, instanceId: BOX_ID } : null,
        list: async () => [{ instance: {}, instanceId: BOX_ID }],
        destroy: async () => undefined,
        runCommand: async (_box, command, commandOptions) => {
          recorded.commands.push(command);

          if (options.failCommand === true && command.includes("tar -xzpof")) {
            return { stdout: "", stderr: "forced extraction failure", exitCode: 2, durationMs: 0 };
          }

          const ran = await runLocalCommand(root, command, commandOptions, options.envOverride);

          return { ...ran, stdout: ran.stdout.slice(0, options.stdoutCap) };
        },
        getInfo: async () => ({
          id: BOX_ID,
          provider: "local-test",
          status: "running",
          createdAt,
          timeout: 0,
        }),
        getUrl: async () => "http://localhost",
        filesystem: {
          readFile: async (_box, path) => readFileSync(resolvedOf(path), "utf8"),
          writeFile: async (_box, path, content, _runCommand, writeOptions) => {
            recorded.writes.push(path);
            const target = resolvedOf(path);
            mkdirSync(dirname(target), { recursive: true });
            writeFileSync(target, content, { encoding: "utf8", mode: writeOptions?.mode });
            recorded.writeModes.push(modeOf(target));

            if (options.failUploadAfterWrite === true) {
              throw new Error("upload interrupted after staging");
            }
          },
          mkdir: async (_box, path) => {
            mkdirSync(resolvedOf(path), { recursive: true });
          },
          readdir: async () => [],
          exists: async (_box, path) => existsSync(resolvedOf(path)),
          remove: async (_box, path) => {
            rmSync(resolvedOf(path), { force: true, recursive: true });
          },
        },
      },
    },
  })({});
}

const localSandbox = (context: TestContext, options: LocalProviderOptions = {}) =>
  Effect.promise(async () => {
    const root = await temporaryDirectory(context, "file-bytes");
    const recorded: RecordedCalls = { writes: [], writeModes: [], commands: [] };
    const service = computeSandbox(localProvider(root, recorded, options), { vcpus: 2 });

    return { root, recorded, service };
  });

function modeOf(path: string): number {
  return statSync(path).mode & 0o777;
}

function stagedArchive(recorded: RecordedCalls): string {
  const [path] = recorded.writes;

  if (path === undefined) throw new Error("no archive was staged");

  return path;
}

it.effect(
  "writes UTF-8 files with parent directories, a private 0600 staged archive, special filenames, and POSIX modes including 0444 overwrites",
  (context) =>
    Effect.gen(function* () {
      const { root, recorded, service } = yield* localSandbox(context);
      const opened = yield* service.create(CREATE_ASK);
      const encoder = new TextEncoder();

      const authPath = join(root, "nested/deep/auth.header");
      const scriptPath = join(root, "bin/run 'me' now.sh");
      const readonlyPath = join(root, "patch/runner.js");
      const unicodePath = join(root, "docs/héllo.txt");

      yield* service.writeFiles(opened, [
        {
          path: authPath,
          contents: encoder.encode(`Authorization: Bearer ${SECRET_TOKEN}\n`),
          mode: 0o600,
        },
        { path: scriptPath, contents: encoder.encode("#!/bin/sh\necho hi\n"), mode: 0o755 },
        { path: readonlyPath, contents: encoder.encode("v1"), mode: 0o444 },
        { path: unicodePath, contents: encoder.encode("café — 日本語 🚀\n"), mode: 0o644 },
      ]);

      expect(readFileSync(authPath, "utf8")).toBe(`Authorization: Bearer ${SECRET_TOKEN}\n`);
      expect(modeOf(authPath)).toBe(0o600);
      expect(readFileSync(scriptPath, "utf8")).toBe("#!/bin/sh\necho hi\n");
      expect(modeOf(scriptPath)).toBe(0o755);
      expect(readFileSync(readonlyPath, "utf8")).toBe("v1");
      expect(modeOf(readonlyPath)).toBe(0o444);
      expect(readFileSync(unicodePath, "utf8")).toBe("café — 日本語 🚀\n");
      expect(modeOf(unicodePath)).toBe(0o644);

      expect(recorded.writes).toHaveLength(1);
      expect(recorded.writeModes).toEqual([0o600]);
      expect(recorded.commands).toHaveLength(1);
      expect(recorded.commands.every((cmd) => !cmd.includes(SECRET_TOKEN))).toBe(true);
      expect(existsSync(stagedArchive(recorded))).toBe(false);

      yield* service.writeFiles(opened, [
        { path: readonlyPath, contents: encoder.encode("v2"), mode: 0o444 },
      ]);

      expect(readFileSync(readonlyPath, "utf8")).toBe("v2");
      expect(modeOf(readonlyPath)).toBe(0o444);
    }),
);

it.effect(
  "round-trips binary bytes without corruption and supports bounded, zero, NaN, and infinite reads",
  (context) =>
    Effect.gen(function* () {
      const { root, service } = yield* localSandbox(context);
      const opened = yield* service.create(CREATE_ASK);
      const binaryPath = join(root, "media/frame.gif");
      const allBytes = Uint8Array.from({ length: 256 }, (_value, index) => index);

      yield* service.writeFiles(opened, [{ path: binaryPath, contents: allBytes, mode: 0o644 }]);

      const full = yield* service.readFile(opened, binaryPath, 1024);
      const infinite = yield* service.readFile(opened, binaryPath, Number.POSITIVE_INFINITY);
      const truncated = yield* service.readFile(opened, binaryPath, 16);
      const empty = yield* service.readFile(opened, binaryPath, 0);
      const notANumber = yield* service.readFile(opened, binaryPath, Number.NaN);

      expect(full).toEqual(allBytes);
      expect(infinite).toEqual(allBytes);
      expect(truncated).toEqual(allBytes.subarray(0, 16));
      expect(empty).toEqual(new Uint8Array(0));
      expect(notANumber).toEqual(new Uint8Array(0));
    }),
);

it.effect("reads files whole when the provider cuts a command's output at 1 MiB", (context) =>
  Effect.gen(function* () {
    const { root, service } = yield* localSandbox(context, { stdoutCap: PROVIDER_STDOUT_CAP });
    const opened = yield* service.create(CREATE_ASK);
    const target = join(root, "it's a page.html");

    for (const length of [935_323, 1_048_576, 1_258_291]) {
      const contents = patternedBytes(length);
      writeFileSync(target, contents);

      const whole = yield* service.readFile(opened, target, 8 * 1024 * 1024);
      const bounded = yield* service.readFile(opened, target, 900_001);

      expect(whole !== undefined && Buffer.compare(whole, contents)).toBe(0);
      expect(bounded !== undefined && Buffer.compare(bounded, contents.subarray(0, 900_001))).toBe(
        0,
      );
    }
  }),
);

it.effect(
  "fails when a command's output is cut short instead of returning partial bytes",
  (context) =>
    Effect.gen(function* () {
      for (const stdoutCap of [0, 3, 65_536]) {
        const { root, service } = yield* localSandbox(context, { stdoutCap });
        const opened = yield* service.create(CREATE_ASK);
        const target = join(root, "cut.bin");
        writeFileSync(target, patternedBytes(100_000));

        const outcome = yield* Effect.exit(service.readFile(opened, target, 1024 * 1024));

        expect(
          Exit.isFailure(outcome) &&
            outcome.cause.reasons[0]?._tag === "Fail" &&
            outcome.cause.reasons[0].error instanceof SandboxUnavailable,
        ).toBe(true);
      }
    }),
);

it.effect("deduplicates duplicate paths keeping the last contents and mode", (context) =>
  Effect.gen(function* () {
    const { root, service } = yield* localSandbox(context);
    const opened = yield* service.create(CREATE_ASK);
    const encoder = new TextEncoder();
    const target = join(root, "dup/file.txt");

    yield* service.writeFiles(opened, [
      { path: target, contents: encoder.encode("first"), mode: 0o644 },
      { path: join(root, "dup/./file.txt"), contents: encoder.encode("second"), mode: 0o600 },
    ]);

    expect(readFileSync(target, "utf8")).toBe("second");
    expect(modeOf(target)).toBe(0o600);
  }),
);

it.effect("writes 654 skill files in a single archive upload and extraction", (context) =>
  Effect.gen(function* () {
    const { root, recorded, service } = yield* localSandbox(context);
    const opened = yield* service.create(CREATE_ASK);
    const encoder = new TextEncoder();

    const skills = Array.from({ length: SKILL_BATCH_COUNT }, (_value, index) => ({
      path: join(root, `skills/skill-${index}/SKILL.md`),
      contents: encoder.encode(`# Skill ${index}\nBody for skill ${index}\n`),
      mode: index % 2 === 0 ? 0o644 : 0o755,
    }));

    yield* service.writeFiles(opened, skills);

    expect(recorded.writes).toHaveLength(1);
    expect(recorded.commands).toHaveLength(1);
    expect(existsSync(stagedArchive(recorded))).toBe(false);
    expect(readFileSync(join(root, "skills/skill-0/SKILL.md"), "utf8")).toBe(
      "# Skill 0\nBody for skill 0\n",
    );
    expect(readFileSync(join(root, `skills/skill-${SKILL_BATCH_COUNT - 1}/SKILL.md`), "utf8")).toBe(
      `# Skill ${SKILL_BATCH_COUNT - 1}\nBody for skill ${SKILL_BATCH_COUNT - 1}\n`,
    );
    expect(modeOf(join(root, "skills/skill-1/SKILL.md"))).toBe(0o755);
  }),
);

it.effect(
  "writes relative paths into the sandbox working directory and skips empty batches",
  (context) =>
    Effect.gen(function* () {
      const { root, recorded, service } = yield* localSandbox(context);
      const opened = yield* service.create(CREATE_ASK);
      const encoder = new TextEncoder();

      yield* service.writeFiles(opened, []);
      expect(recorded.writes).toHaveLength(0);
      expect(recorded.commands).toHaveLength(0);

      yield* service.writeFiles(opened, [
        { path: "rel/dir/note.txt", contents: encoder.encode("relative"), mode: 0o644 },
      ]);

      expect(readFileSync(join(root, "rel/dir/note.txt"), "utf8")).toBe("relative");
      const readBack = yield* service.readFile(opened, "rel/dir/note.txt", 64);
      expect(new TextDecoder().decode(readBack)).toBe("relative");
    }),
);

it.effect(
  "returns undefined for missing files and fails for directories or untraversable ancestors",
  (context) =>
    Effect.gen(function* () {
      const { root, service } = yield* localSandbox(context);
      const opened = yield* service.create(CREATE_ASK);
      const missing = join(root, "does/not/exist.txt");

      expect(yield* service.readFile(opened, missing, 128)).toBeUndefined();
      expect(yield* service.readFile(opened, missing, 0)).toBeUndefined();

      const dirExit = yield* Effect.exit(service.readFile(opened, root, 128));
      expect(Exit.isFailure(dirExit)).toBe(true);
      expect(Exit.isFailure(dirExit) && dirExit.cause.reasons[0]?._tag === "Fail").toBe(true);

      if (process.getuid?.() !== 0) {
        const lockedDir = join(root, "locked");
        const insideLocked = join(lockedDir, "secret.txt");
        mkdirSync(lockedDir);
        writeFileSync(insideLocked, "secret");
        chmodSync(lockedDir, 0o000);

        context.onTestFinished(() => {
          chmodSync(lockedDir, 0o700);
        });

        const deniedExit = yield* Effect.exit(service.readFile(opened, insideLocked, 128));
        expect(Exit.isFailure(deniedExit)).toBe(true);
        expect(
          Exit.isFailure(deniedExit) &&
            deniedExit.cause.reasons[0]?._tag === "Fail" &&
            deniedExit.cause.reasons[0].error instanceof SandboxUnavailable,
        ).toBe(true);
      }
    }),
);

it.effect("fails when the base64 encoder fails instead of returning partial bytes", (context) =>
  Effect.gen(function* () {
    const fakeBin = yield* Effect.promise(() => temporaryDirectory(context, "fake-bin"));
    const fakeBase64 = join(fakeBin, "base64");
    writeFileSync(fakeBase64, "#!/bin/sh\necho encoder boom >&2\nexit 1\n", { mode: 0o755 });

    const { root, service } = yield* localSandbox(context, {
      envOverride: { PATH: `${fakeBin}:${process.env.PATH ?? ""}` },
    });

    const opened = yield* service.create(CREATE_ASK);
    const target = join(root, "sample.txt");
    writeFileSync(target, "hello world");

    const outcome = yield* Effect.exit(service.readFile(opened, target, 64));

    expect(Exit.isFailure(outcome)).toBe(true);
    expect(
      Exit.isFailure(outcome) &&
        outcome.cause.reasons[0]?._tag === "Fail" &&
        outcome.cause.reasons[0].error instanceof SandboxUnavailable,
    ).toBe(true);
  }),
);

it.effect("removes the staged archive when extraction fails", (context) =>
  Effect.gen(function* () {
    const { root, recorded, service } = yield* localSandbox(context, { failCommand: true });
    const opened = yield* service.create(CREATE_ASK);
    const encoder = new TextEncoder();

    const outcome = yield* Effect.exit(
      service.writeFiles(opened, [
        { path: join(root, "fail.txt"), contents: encoder.encode("data"), mode: 0o644 },
      ]),
    );

    expect(Exit.isFailure(outcome)).toBe(true);
    expect(recorded.writes).toHaveLength(1);
    expect(existsSync(stagedArchive(recorded))).toBe(false);
    expect(
      Exit.isFailure(outcome) &&
        outcome.cause.reasons[0]?._tag === "Fail" &&
        outcome.cause.reasons[0].error instanceof SandboxUnavailable,
    ).toBe(true);
  }),
);

it.effect("removes the staged archive when upload rejects after writing", (context) =>
  Effect.gen(function* () {
    const { root, recorded, service } = yield* localSandbox(context, {
      failUploadAfterWrite: true,
    });

    const opened = yield* service.create(CREATE_ASK);
    const encoder = new TextEncoder();

    const outcome = yield* Effect.exit(
      service.writeFiles(opened, [
        { path: join(root, "fail-upload.txt"), contents: encoder.encode("data"), mode: 0o644 },
      ]),
    );

    expect(Exit.isFailure(outcome)).toBe(true);
    expect(recorded.writes).toHaveLength(1);
    expect(existsSync(stagedArchive(recorded))).toBe(false);
    expect(
      Exit.isFailure(outcome) &&
        outcome.cause.reasons[0]?._tag === "Fail" &&
        outcome.cause.reasons[0].error instanceof SandboxUnavailable,
    ).toBe(true);
  }),
);

it.effect(
  "stages files in one upload and no command, and its landing line extracts them and removes the archive",
  (context) =>
    Effect.gen(function* () {
      const { root, recorded, service } = yield* localSandbox(context);
      const opened = yield* service.create(CREATE_ASK);
      const script = join(root, "boot/it's bootstrap.sh");

      const landing = yield* service.stageFiles(opened, [
        { path: script, contents: new TextEncoder().encode("#!/bin/sh\n"), mode: 0o700 },
      ]);

      expect(recorded.writes).toHaveLength(1);
      expect(recorded.writeModes).toEqual([0o600]);
      expect(recorded.commands).toEqual([]);
      expect(existsSync(script)).toBe(false);

      const landed = yield* Effect.promise(() =>
        runLocalCommand(root, landing, undefined, undefined),
      );

      expect(landed.exitCode).toBe(0);
      expect(readFileSync(script, "utf8")).toBe("#!/bin/sh\n");
      expect(modeOf(script)).toBe(0o700);
      expect(existsSync(stagedArchive(recorded))).toBe(false);
    }),
);
