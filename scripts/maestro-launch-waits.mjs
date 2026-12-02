// maestro-launch-waits.mjs -- fails on an iOS Maestro flow whose launch is not followed by a wait of half a minute or more.
//
//   node scripts/maestro-launch-waits.mjs
//
// Note that a launch is waited out for half a minute, because Maestro's
// launchApp answers before the app stands in front: the driver's first reads
// after it are SpringBoard's, and on a loaded runner the app's first words
// stood some 21 seconds after the launch (run 46763338728's manager-thread),
// so a shorter first wait failed with its words on screen. A launch counts
// as waited out where the first step after it, past an orientation or
// another branch's launch, is an `extendedWaitUntil` of at least 30000 ms,
// or a subflow whose own first wait is. Each finding prints as the flow's
// path and what follows its launch, and any finding exits 1.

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

// The first wait the steps make, depth first and into the subflows they run, in ms; 0 where they make none.
function firstWait(steps, file) {
  for (const step of steps) {
    const key = keyOf(step);
    const body = step?.[key];

    if (key === "extendedWaitUntil") return timeoutOf(body);

    // Note that a `runFlow` names its subflow as its `file`, or as its whole value written short.
    const named = key === "runFlow" ? (body instanceof Object ? body.file : body) : undefined;
    const subflow = named === undefined ? undefined : join(dirname(file), named);

    const found =
      subflow === undefined
        ? firstWait(nestedOf(step), file)
        : firstWait(stepsOf(subflow), subflow);

    if (found > 0) return found;
  }

  return 0;
}

// Each launch among the steps, `following` being what runs after them, not waited out.
function findings(steps, following, file) {
  return steps.flatMap((step, index) => {
    const after = [...steps.slice(index + 1), ...following];
    const inner = findings(nestedOf(step), after, file);

    if (keyOf(step) !== "launchApp") return inner;
    const next = after.find((each) => !passedOver(each));

    if (
      next !== undefined &&
      firstWait([next], file) >= LAUNCH_WAIT_MS &&
      ["extendedWaitUntil", "runFlow"].includes(keyOf(next))
    ) {
      return inner;
    }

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
