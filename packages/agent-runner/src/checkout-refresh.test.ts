import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { refreshCheckouts } from "./checkout-refresh.js";

const ENV = {
  ...(process.env.PATH === undefined ? undefined : { PATH: process.env.PATH }),
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
};

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", env: ENV, stdio: "pipe" }).trim();
}

function commit(cwd: string, file: string): string {
  writeFileSync(join(cwd, file), `${file}\n`);
  git(cwd, "add", "-A");
  git(cwd, "commit", "--quiet", "-m", file);

  return git(cwd, "rev-parse", "HEAD");
}

interface World {
  readonly root: string;
  readonly origin: string;
  readonly checkout: string;
  readonly copy: string;
  readonly advance: () => string;
}

const world = Effect.acquireRelease(
  Effect.sync((): World => {
    const root = mkdtempSync(join(tmpdir(), "checkout-refresh-"));
    const origin = join(root, "origin.git");
    const upstream = join(root, "upstream");
    git(root, "init", "--quiet", "--bare", "--initial-branch=main", origin);
    git(root, "clone", "--quiet", origin, upstream);
    git(upstream, "checkout", "--quiet", "-b", "main");
    commit(upstream, "first.txt");
    git(upstream, "push", "--quiet", "origin", "main");
    const checkout = join(root, "repository");
    git(root, "clone", "--quiet", origin, checkout);
    mkdirSync(join(root, "owner"));
    const copy = join(root, "owner", "name");
    git(root, "clone", "--quiet", origin, copy);

    const advance = () => {
      const head = commit(upstream, `${Date.now()}-${Math.random()}.txt`);
      git(upstream, "push", "--quiet", "origin", "main");

      return head;
    };

    return { root, origin, checkout, copy, advance };
  }),
  ({ root }) => Effect.sync(() => rmSync(root, { recursive: true, force: true })),
);

it.effect(
  "fast-forwards a clean checkout on its default branch and the workspace's repository copies",
  () =>
    Effect.gen(function* () {
      const { checkout, copy, advance } = yield* world;
      const head = advance();

      yield* refreshCheckouts(ENV, checkout);

      expect(git(checkout, "rev-parse", "HEAD")).toBe(head);
      expect(git(copy, "rev-parse", "HEAD")).toBe(head);
    }).pipe(Effect.scoped),
);

it.effect("leaves a checkout with changes, or on another branch, as it stands", () =>
  Effect.gen(function* () {
    const { checkout, copy, advance } = yield* world;
    const checkoutHead = git(checkout, "rev-parse", "HEAD");
    writeFileSync(join(checkout, "first.txt"), "edited\n");
    git(copy, "checkout", "--quiet", "-b", "feature");
    const copyHead = git(copy, "rev-parse", "HEAD");
    advance();

    yield* refreshCheckouts(ENV, checkout);

    expect(git(checkout, "rev-parse", "HEAD")).toBe(checkoutHead);
    expect(git(checkout, "status", "--porcelain")).toBe("M first.txt");
    expect(git(copy, "rev-parse", "HEAD")).toBe(copyHead);
    expect(git(copy, "symbolic-ref", "--short", "HEAD")).toBe("feature");
  }).pipe(Effect.scoped),
);

it.effect("succeeds without touching the checkout when the fetch fails", () =>
  Effect.gen(function* () {
    const { root, checkout } = yield* world;
    const head = git(checkout, "rev-parse", "HEAD");
    git(checkout, "remote", "set-url", "origin", join(root, "missing.git"));

    yield* refreshCheckouts(ENV, checkout);

    expect(git(checkout, "rev-parse", "HEAD")).toBe(head);
  }).pipe(Effect.scoped),
);
