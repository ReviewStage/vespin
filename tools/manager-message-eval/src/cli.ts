import { createHash } from "node:crypto";
import { appendFile, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { WORKING_STYLE } from "@repo/settings";
import { Predicate } from "effect";
import { CASES, type EvalCase } from "./cases.js";
import {
  ACTION,
  CRITERION,
  gradeOf,
  judgedItems,
  sentOf,
  type Verdicts,
  WEIGHT,
} from "./checks.js";
import { JUDGE_MODEL, judge } from "./judge.js";
import { managerPrompt, managerTools } from "./manager.js";
import { EFFORT, MODEL, runCase } from "./run.js";

const COMMAND = {
  LIST: "list",
  CHECK: "check",
  RUN: "run",
} as const;

const TEST_SHARE = 0.4;

function say(line: string): void {
  process.stdout.write(`${line}\n`);
}

const PRICE_PER_MILLION = {
  [MODEL]: { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.4 },
  [JUDGE_MODEL]: { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
} as const;

const ESTIMATE_PER_RUN_USD = 0.07;

const DEFAULT_REPS = 3;

function rankOf(id: string): string {
  return createHash("sha256").update(id).digest("hex");
}

export function testIds(cases: readonly EvalCase[]): ReadonlySet<string> {
  const situations = [...new Set(cases.map((each) => each.situation))];

  return new Set(
    situations.flatMap((situation) => {
      const ranked = cases
        .flatMap((each) => (each.situation === situation ? [each.id] : []))
        .sort((a, b) => rankOf(a).localeCompare(rankOf(b)));

      return ranked.slice(0, Math.round(ranked.length * TEST_SHARE));
    }),
  );
}

function flagOf(args: readonly string[], name: string): string | undefined {
  const at = args.indexOf(`--${name}`);

  if (at === -1) return undefined;

  const value = args[at + 1];

  if (value === undefined || value.startsWith("--")) throw new Error(`--${name} needs a value`);

  return value;
}

function repsOf(args: readonly string[]): number {
  const given = flagOf(args, "reps");
  const reps = given === undefined ? DEFAULT_REPS : Number(given);

  if (!Number.isSafeInteger(reps) || reps < 1)
    throw new Error("--reps must be a whole number of 1 or more");

  return reps;
}

function casesOf(args: readonly string[]): readonly EvalCase[] {
  const only = flagOf(args, "case");

  if (only === undefined) return CASES;

  const found = CASES.filter((each) => each.id === only);

  if (found.length === 0) throw new Error(`No case is named ${only}; see \`eval list\`.`);

  return found;
}

function blockText(block: Anthropic.ContentBlockParam): readonly string[] {
  if (block.type === "text") return [block.text];

  if (block.type === "tool_use") return [`[${block.name}] ${JSON.stringify(block.input)}`];

  return [];
}

function situationOf(each: EvalCase): string {
  const earlier = each.history.flatMap((message) => {
    const { content } = message;
    const lines = Predicate.isString(content) ? [content] : content.flatMap(blockText);

    return lines.map(
      (line) =>
        `${message.role === "user" ? "Earlier, to the Manager" : "Earlier, the Manager"}: ${line}`,
    );
  });

  return [...earlier, each.turn].join("\n\n");
}

function listCases(): void {
  const test = testIds(CASES);

  for (const each of CASES) {
    const split = test.has(each.id) ? "test " : "train";
    say(`${split}  ${each.situation.padEnd(16)} ${each.workingStyle.padEnd(14)} ${each.id}`);
  }

  say(`\n${CASES.length} cases, ${test.size} held out for test.`);
}

function checkCases(): void {
  const failed = CASES.flatMap((each) => {
    const verdicts: Verdicts = Object.fromEntries(
      judgedItems(each.expected).map((item) => [item, true]),
    );

    const grade = gradeOf(each.expected, each.good, verdicts);

    return grade.score === 100 ? [] : [`${each.id}: ${JSON.stringify(grade)}`];
  });

  const tools = managerTools();
  const prompt = managerPrompt(WORKING_STYLE.BALANCED);
  say(
    `Manager prompt: ${prompt.length} chars; tools: ${tools.map((tool) => tool.name).join(", ")}`,
  );

  if (failed.length > 0) {
    say(`These cases' good answers fail the code checks:\n${failed.join("\n")}`);
    process.exitCode = 1;

    return;
  }

  say(`All ${CASES.length} good answers pass the code checks (judge assumed yes).`);
}

interface Billed {
  readonly input_tokens: number;
  readonly output_tokens: number;
  readonly cache_creation_input_tokens: number | null;
  readonly cache_read_input_tokens: number | null;
}

function costOf(model: string, usage: Billed): number {
  const price = model === JUDGE_MODEL ? PRICE_PER_MILLION[JUDGE_MODEL] : PRICE_PER_MILLION[MODEL];

  return (
    (usage.input_tokens * price.input +
      usage.output_tokens * price.output +
      (usage.cache_creation_input_tokens ?? 0) * price.cacheWrite +
      (usage.cache_read_input_tokens ?? 0) * price.cacheRead) /
    1_000_000
  );
}

async function runCases(args: readonly string[]): Promise<void> {
  const reps = repsOf(args);
  const out = resolve(flagOf(args, "out") ?? ".claude/hillclimb/manager-messages/baseline");
  const cases = casesOf(args);
  const runs = cases.length * reps;

  say(
    `${cases.length} cases × ${reps} reps = ${runs} runs on ${MODEL} (effort ${EFFORT}), judged by ${JUDGE_MODEL}; about $${(runs * ESTIMATE_PER_RUN_USD).toFixed(2)}. Writing to ${out}.`,
  );

  if (!args.includes("--yes")) {
    say("Nothing ran. Pass --yes to spend.");

    return;
  }

  const client = new Anthropic();
  const tools = managerTools();
  const test = testIds(CASES);
  await mkdir(dirname(out), { recursive: true });
  const draft = await mkdtemp(`${out}.run-`);
  await mkdir(join(draft, "traces"));
  say(`Writing to ${draft} until the run finishes.`);
  let spent = 0;

  for (const each of cases) {
    const system = managerPrompt(each.workingStyle);

    for (let rep = 0; rep < reps; rep += 1) {
      const run = await runCase(client, each, system, tools);
      const sent = sentOf(run.calls);

      await writeFile(
        join(draft, "traces", `${each.id}_rep${rep}.json`),
        JSON.stringify(run.trace, null, 2),
      );

      const items = each.expected.action === ACTION.NONE ? [] : judgedItems(each.expected);

      const judged =
        sent === undefined || items.length === 0
          ? undefined
          : await judge(client, situationOf(each), sent, items);

      const grade = gradeOf(each.expected, run.calls, judged?.verdicts ?? {});

      const cost =
        costOf(run.model, run.usage) +
        (judged === undefined ? 0 : costOf(judged.model, judged.usage));

      spent += cost;

      await appendFile(
        join(draft, "results.jsonl"),
        `${JSON.stringify({
          prompt_id: each.id,
          rep,
          prompt: each.turn,
          tags: [each.situation, each.workingStyle, test.has(each.id) ? "test" : "train"],
          grade,
          explanation: judged?.reasons ?? {},
          model: run.model,
          usage: run.usage,
          judge_model: judged?.model,
          judge_usage: judged?.usage,
          cost_usd: cost,
          stop_reason: run.stopReason,
        })}\n`,
      );

      say(`${each.id} rep ${rep}: ${grade.score} ($${spent.toFixed(2)} so far)`);
    }
  }

  await writeFile(
    join(draft, "summary.json"),
    JSON.stringify(
      {
        description: "Manager writing words as on main",
        target: "tools",
        weights: WEIGHT,
        criteria: Object.values(CRITERION),
      },
      null,
      2,
    ),
  );

  await rm(out, { recursive: true, force: true });
  await rename(draft, out);
  say(`Done: ${out}`);
}

const [command = COMMAND.LIST, ...rest] = process.argv.slice(2);

if (command === COMMAND.CHECK) checkCases();
else if (command === COMMAND.RUN) await runCases(rest);
else listCases();
