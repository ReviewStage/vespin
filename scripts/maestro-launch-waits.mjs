// maestro-launch-waits.mjs -- fails on an iOS Maestro flow whose launch is not followed by a wait of half a minute or more.
//
//   node scripts/maestro-launch-waits.mjs
//
// Note that a launch is waited out for half a minute, because Maestro's
// launchApp answers before the app stands in front: the driver's first reads
// after it are SpringBoard's, and on a loaded runner the app's first words
// stood some 21 seconds after the launch (run 46763338728's manager-thread),
// so a shorter first wait failed with its words on screen. A launch counts
// as waited out where, past an orientation or another branch's launch,
// every path the steps after it may take, into the subflows they run, waits
// with an `extendedWaitUntil` of at least 30000 ms before it touches the
// screen; a block run under a condition counts only where the path that
// skips it waits too, since an iPhone runs no iPad branch, and a block run
// only once an element shows (`when: visible`) touches nothing before the
// app stands, so it is passed over. Each finding
// prints as the flow's path and what follows its launch, and any finding
// exits 1.

import { readFileSync } from "node:fs";
import { glob } from "node:fs/promises";
import { dirname, join } from "node:path";
import { exit } from "node:process";
import { fileURLToPath } from "node:url";
import { parseAllDocuments } from "yaml";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FLOWS = "apps/mobile/maestro/**/*.yaml";
const LAUNCH_WAIT_MS = 30000;
const PASSED_OVER = new Set(["setOrientation", "launchApp"]);

// Steps that leave the screen alone, passed over on the way to a wait.
const QUIET = new Set(["waitForAnimationToEnd", "setOrientation", "evalScript"]);

// A step's command, the key it holds or the word it is (`- waitForAnimationToEnd`).
const keyOf = (step) => (step instanceof Object ? Object.keys(step)[0] : step);
const timeoutOf = (body) => Number(String(body?.timeout ?? "0"));

// A flow's steps, its last document; none for a file that holds no steps, as the workspace config.
function stepsOf(file) {
  const steps = parseAllDocuments(readFileSync(join(ROOT, file), "utf8"))
    .at(-1)
    ?.toJS();

  return Array.isArray(steps) ? steps : [];
}

// The steps a block runs inline, as a `runFlow`'s or a `repeat`'s commands; none for any other step.
const nestedOf = (step) => {
  const body = step?.[keyOf(step)];

  return Array.isArray(body?.commands) ? body.commands : [];
};

// Whether a step is passed over on the way to a launch's wait: a block that only turns the window or launches in another branch.
function passedOver(step) {
  const nested = nestedOf(step);

  return (
    keyOf(step) === "runFlow" &&
    nested.length > 0 &&
    nested.every((each) => PASSED_OVER.has(keyOf(each)))
  );
}

// The steps a `runFlow` runs, inline or from the subflow it names as its `file` or as its whole value written short; undefined for any other step.
function runOf(step, file) {
  const key = keyOf(step);
  const body = step?.[key];

  if (key === "repeat") return { steps: nestedOf(step), file };

  if (key !== "runFlow") return undefined;

  const named = body instanceof Object ? body.file : body;

  return named === undefined
    ? { steps: nestedOf(step), file }
    : { steps: stepsOf(join(dirname(file), named)), file: join(dirname(file), named) };
}

// Whether a block runs only once the screen shows an element (`when: visible`), and so never touches it before the app stands in front.
const seesFirst = (step) => step?.[keyOf(step)]?.when?.visible !== undefined;

// The wait the steps make before they touch the screen, in ms, on every path they may take; 0 where some path touches it first, and undefined where they do neither.
// Note that a block run only under a condition (`when`, or a repeat's `while`) may be skipped, so its wait counts only where the steps after it wait as long too.
function firstWait(steps, file) {
  for (const [index, step] of steps.entries()) {
    const key = keyOf(step);

    if (key === "extendedWaitUntil") return timeoutOf(step[key]);

    if (QUIET.has(key) || seesFirst(step)) continue;

    const run = runOf(step, file);

    if (run === undefined) return 0;

    const inside = firstWait(run.steps, run.file);
    const conditional = step[key]?.when !== undefined || step[key]?.while !== undefined;

    if (!conditional && inside === undefined) continue;

    if (!conditional) return inside;

    const skipped = firstWait(steps.slice(index + 1), file);

    if (inside === undefined) return skipped;

    return skipped === undefined ? inside : Math.min(inside, skipped);
  }

  return undefined;
}

// Each launch among the steps, `following` being what runs after them, not waited out.
function findings(steps, following, file) {
  return steps.flatMap((step, index) => {
    const after = [...steps.slice(index + 1), ...following];
    const inner = findings(nestedOf(step), after, file);

    if (keyOf(step) !== "launchApp") return inner;

    // Note that the launch's own passed-over steps are skipped, and nothing is left where every step after it is one.
    const start = after.findIndex((each) => !passedOver(each));
    const rest = start === -1 ? [] : after.slice(start);
    const next = rest[0];

    if ((firstWait(rest, file) ?? 0) >= LAUNCH_WAIT_MS) return inner;

    return [
      ...inner,
      `${file}: ${keyOf(next) ?? "nothing"} after launchApp, not a wait of ${LAUNCH_WAIT_MS} ms or more`,
    ];
  });
}

const found = [];

for await (const file of glob(FLOWS, { cwd: ROOT })) {
  found.push(...findings(stepsOf(file), [], file));
}

if (found.length > 0) {
  console.error(
    `error: a launch must be waited out for half a minute or more (scripts/maestro-launch-waits.mjs):\n${found.sort().join("\n")}`,
  );
  exit(1);
}
