import { PRODUCT_NAME } from "@repo/features/product-name";
import { countWords } from "@repo/features/words";
import { Duration, Effect } from "effect";
import { Reporter } from "../effect/seams.js";
import { forgetRunnerGroups, keptRunnerGroups } from "../local-agent-state.js";

const KILL_GRACE = Duration.seconds(3);

function signaled(group: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(-group, signal);

    return true;
  } catch {
    return false;
  }
}

export const hostRunnersLeftStopped = Effect.fnUntraced(function* (
  stateRoot: string,
  bootedAt: number,
) {
  const { report } = yield* Reporter;
  const { groups, unread } = yield* keptRunnerGroups(stateRoot);

  const alive = groups
    .filter((record) => record.startedAt >= bootedAt && record.group !== process.pid)
    .map((record) => record.group)
    .filter((group) => signaled(group, 0));

  if (alive.length > 0) {
    report(
      `${PRODUCT_NAME} host: ending ${countWords(alive.length, { one: "agent runner", many: "agent runners" })} a daemon before this one left running.`,
    );

    for (const group of alive) signaled(group, "SIGTERM");
    yield* Effect.sleep(KILL_GRACE);

    for (const group of alive) {
      if (signaled(group, 0)) signaled(group, "SIGKILL");
    }
  }

  if (unread > 0) {
    report(
      `${PRODUCT_NAME} host: ${countWords(unread, { one: "agent runner record", many: "agent runner records" })} could not be read, so any runner still going from them was not ended.`,
    );
  }

  yield* forgetRunnerGroups(stateRoot);
});
