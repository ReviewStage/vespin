import { execFile } from "node:child_process";
import { dirname } from "node:path";
import { promisify } from "node:util";
import { Clock, Duration, Effect, Ref } from "effect";

const execFileAsync = promisify(execFile);

export const CHECKOUT_REFRESH = {
  EVERY: Duration.minutes(10),
  TIMEOUT: Duration.seconds(60),
} as const;

const REFRESH_SCRIPT = [
  "set -u",
  "refresh() (",
  '  cd "$1" || exit 0',
  '  [ "$(git rev-parse --show-toplevel 2>/dev/null)" = "$(pwd -P)" ] || exit 0',
  "  git_dir=$(git rev-parse --absolute-git-dir) || exit 0",
  "  default=$(git symbolic-ref --quiet --short refs/remotes/origin/HEAD) || exit 0",
  "  default=${default#origin/}",
  '  [ "$(git symbolic-ref --quiet --short HEAD)" = "$default" ] || exit 0',
  '  for state in MERGE_HEAD CHERRY_PICK_HEAD REVERT_HEAD rebase-merge rebase-apply; do [ -e "$git_dir/$state" ] && exit 0; done',
  '  [ -z "$(git status --porcelain)" ] || exit 0',
  '  git fetch --quiet origin "$default" && git merge --ff-only --no-overwrite-ignore --quiet "origin/$default"',
  ")",
  'refresh "$1"',
  'for git in "$2"/*/*/.git; do [ -d "$git" ] && refresh "$(dirname "$git")"; done',
  "exit 0",
].join("\n");

export function refreshCheckouts(
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
): Effect.Effect<void> {
  return Effect.tryPromise(() =>
    execFileAsync(
      "timeout",
      [
        "-s",
        "KILL",
        String(Duration.toSeconds(CHECKOUT_REFRESH.TIMEOUT)),
        "sh",
        "-c",
        REFRESH_SCRIPT,
        "sh",
        cwd,
        dirname(cwd),
      ],
      { env: { ...env, GIT_TERMINAL_PROMPT: "0" } },
    ),
  ).pipe(Effect.ignore);
}

export const checkoutRefresher = Effect.fnUntraced(function* (
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
) {
  const scope = yield* Effect.scope;
  const last = yield* Ref.make<number | undefined>(undefined);
  const every = Duration.toMillis(CHECKOUT_REFRESH.EVERY);

  return Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;

    const due = yield* Ref.modify(last, (at): [boolean, number | undefined] =>
      at !== undefined && now - at < every ? [false, at] : [true, now],
    );

    if (due) yield* Effect.forkIn(refreshCheckouts(env, cwd), scope);
  });
});
