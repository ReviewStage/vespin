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

const QUIET = new Set(["waitForAnimationToEnd", "setOrientation", "evalScript"]);

const keyOf = (step) => (step instanceof Object ? Object.keys(step)[0] : step);
const timeoutOf = (body) => Number(String(body?.timeout ?? "0"));

function stepsOf(file) {
  const steps = parseAllDocuments(readFileSync(join(ROOT, file), "utf8"))
    .at(-1)
    ?.toJS();

  return Array.isArray(steps) ? steps : [];
}

const nestedOf = (step) => {
  const body = step?.[keyOf(step)];

  return Array.isArray(body?.commands) ? body.commands : [];
};

function passedOver(step) {
  const nested = nestedOf(step);

  return (
    keyOf(step) === "runFlow" &&
    nested.length > 0 &&
    nested.every((each) => PASSED_OVER.has(keyOf(each)))
  );
}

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

const seesFirst = (step) => step?.[keyOf(step)]?.when?.visible !== undefined;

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

function findings(steps, following, file) {
  return steps.flatMap((step, index) => {
    const after = [...steps.slice(index + 1), ...following];
    const inner = findings(nestedOf(step), after, file);

    if (keyOf(step) !== "launchApp") return inner;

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
