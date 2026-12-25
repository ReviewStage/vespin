import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { link, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { it } from "@effect/vitest";
import { memorySandbox } from "@repo/sandbox/testing";
import { temporaryDirectory } from "@repo/wire/testing";
import { Effect, Exit } from "effect";
import { tempDropped, tempPacked, tempUnpacked } from "./sandbox-temp-archive.js";

const run = promisify(execFile);

const ARCHIVE = "var/lib/vespin/temp.tar";

const CREDENTIAL = "credential-fixture";

const CREDENTIAL_PATHS = [
  ".computesdk/jobs/j1/env",
  ".sandbox-env/1",
  ".vespin-boot-1/bootstrap.sh",
  ".vespin-files-1.tgz.b64",
  "agent-installed-skills/one/SKILL.md",
  "agent-runner/runner.mjs",
  "computesdk-egress/config",
  "vespin-copies-staged/1/credentials.gitconfig",
  "vespin-copies/1/credentials.gitconfig",
  "vespin-home-1/0",
  "vespin-setup/setup.sh",
] as const;

const KEPT_PATHS = ["notes.txt", "work/vespin-home-of-the-agent/kept", "work/run.sh"] as const;

const CUT_SHORT = '#!/bin/sh\n/usr/bin/tar "$@" || exit $?\n';

const boxIn = (root: string, tar?: string) =>
  Effect.promise(async () => {
    const bin = join(root, "bin");
    const temp = join(root, "tmp");
    await mkdir(bin, { recursive: true });
    await mkdir(temp, { recursive: true });
    await writeFile(join(bin, "pkill"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });

    if (tar !== undefined) await writeFile(join(bin, "tar"), tar, { mode: 0o755 });

    const { service, stand } = memorySandbox({
      run: async ({ ask }) => {
        const [, , flag, script, mark, archive, folder, ...rest] = ask.args;

        const args = [flag, script, mark, join(root, archive ?? ""), join(root, folder ?? "")];

        return run("bash", [...args.map(String), ...rest], {
          env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ""}` },
        }).then(
          (ran) => ({ exitCode: 0, ...ran }),
          (failure: { code: number; stderr: string }) => ({
            exitCode: failure.code,
            stdout: "",
            stderr: failure.stderr,
          }),
        );
      },
    });

    const { running } = stand({ name: "box" });

    return { service, place: { name: "box", running }, temp };
  });

const written = (folder: string, paths: readonly string[], contents: string) =>
  Effect.promise(async () => {
    for (const path of paths) {
      await mkdir(dirname(join(folder, path)), { recursive: true });
      await writeFile(join(folder, path), contents);
    }
  });

const listing = (folder: string) =>
  execFileSync("find", [".", "-printf", "%p %y %m %U:%G %T@ %l\\n"], {
    cwd: folder,
    encoding: "utf8",
  })
    .split("\n")
    .filter((line) => line !== "" && !line.startsWith(". "))
    .toSorted();

const blocksOf = (file: string) => execFileSync("stat", ["-c", "%b", file], { encoding: "utf8" });

const linuxOnly = process.platform === "linux" ? it.effect : it.effect.skip;

linuxOnly("a packed /tmp is unpacked as it was, and its archive holds no credential file", (t) =>
  Effect.gen(function* () {
    const root = yield* Effect.promise(() => temporaryDirectory(t, "temp-archive-"));
    const { service, place, temp } = yield* boxIn(root);
    yield* written(temp, KEPT_PATHS, "kept");
    yield* Effect.sync(() =>
      execFileSync(
        "bash",
        [
          "-ec",
          'chmod 750 work/run.sh; ln -s /workspace/.agent/shared shared; ln -s missing work/dangling; touch -d "2026-01-02 03:04:05.123456789" notes.txt; touch -h -d "2025-01-02 03:04:05.5" shared; mkdir -m 700 work/empty; truncate -s 8M work/sparse',
        ],
        { cwd: temp },
      ),
    );
    const before = listing(temp);
    const sparse = join(temp, "work/sparse");
    const blocks = blocksOf(sparse);
    yield* written(temp, CREDENTIAL_PATHS, CREDENTIAL);

    yield* tempPacked(service, place);
    const archive = yield* Effect.promise(() => readFile(join(root, ARCHIVE)));
    yield* Effect.sync(() =>
      execFileSync("bash", ["-ec", 'rm -rf -- "$1"; mkdir -m 755 -- "$1"', "new", temp]),
    );
    yield* tempUnpacked(service, place);

    assert.equal(archive.includes(CREDENTIAL), false);
    assert.deepEqual(listing(temp), before);
    assert.equal(blocksOf(sparse), blocks);
    assert.ok(
      Exit.isFailure(yield* Effect.exit(Effect.tryPromise(() => readFile(join(root, ARCHIVE))))),
    );
  }),
);

for (const { what, spoiled } of [
  { what: "is cut short", spoiled: 'truncate -s 1024 "$archive"' },
  { what: "holds other bytes", spoiled: 'sed -i s/kept/lost/ "$archive"' },
]) {
  linuxOnly(`a /tmp whose archive ${what} is not packed`, (t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(() => temporaryDirectory(t, "temp-archive-"));

      const { service, place, temp } = yield* boxIn(
        root,
        `${CUT_SHORT}archive="${join(root, ARCHIVE)}"\ncase "$1" in --create) ${spoiled} ;; esac\n`,
      );

      yield* written(temp, KEPT_PATHS, "kept");

      assert.ok(Exit.isFailure(yield* Effect.exit(tempPacked(service, place))));
    }),
  );
}

linuxOnly("an archive that does not unpack is kept, and a dropped one is never unpacked", (t) =>
  Effect.gen(function* () {
    const root = yield* Effect.promise(() => temporaryDirectory(t, "temp-archive-"));
    const { service, place, temp } = yield* boxIn(root);
    yield* written(root, [ARCHIVE], "not an archive");

    const unpacked = yield* Effect.exit(tempUnpacked(service, place));
    const kept = yield* Effect.promise(() => readFile(join(root, ARCHIVE), "utf8"));
    yield* tempDropped(service, place);
    yield* tempUnpacked(service, place);

    assert.ok(Exit.isFailure(unpacked));
    assert.equal(kept, "not an archive");
    assert.deepEqual(listing(temp), []);
  }),
);

for (const { how, dropped } of [
  { how: "unpacked", dropped: tempUnpacked },
  { how: "dropped", dropped: tempDropped },
]) {
  linuxOnly(`a /tmp archive is overwritten once ${how}`, (t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(() => temporaryDirectory(t, "temp-archive-"));
      const { service, place, temp } = yield* boxIn(root);
      yield* written(temp, KEPT_PATHS, "kept");
      yield* tempPacked(service, place);
      const sameBlocks = join(root, "same-blocks");
      yield* Effect.promise(() => link(join(root, ARCHIVE), sameBlocks));

      yield* dropped(service, place);

      const left = yield* Effect.promise(() => readFile(sameBlocks));
      assert.equal(left.includes("kept"), false);
    }),
  );
}

linuxOnly("an archive that cannot be overwritten is not dropped", (t) =>
  Effect.gen(function* () {
    const root = yield* Effect.promise(() => temporaryDirectory(t, "temp-archive-"));
    const { service, place } = yield* boxIn(root);
    yield* written(root, [ARCHIVE], "an archive");
    yield* Effect.promise(() =>
      writeFile(join(root, "bin/shred"), "#!/bin/sh\nexit 1\n", { mode: 0o755 }),
    );

    assert.ok(Exit.isFailure(yield* Effect.exit(tempDropped(service, place))));
  }),
);
