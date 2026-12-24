import { Option } from "effect";
import { git, isFailed, type RenderedTool, readWhole, type Sweep } from "./commits.js";
import {
  type Counted,
  countTokens,
  TEXT_KIND,
  type TokenMethod,
  type TokenText,
} from "./tokens.js";

const FIXTURE = {
  CODER: "coder",
  CODER_MANAGED: "coderManaged",
  MANAGER: "manager",
  CHIEF_OF_STAFF: "chiefOfStaff",
} as const;

type Fixture = (typeof FIXTURE)[keyof typeof FIXTURE];

const FIXTURES = Object.values(FIXTURE);

const TOOL_SETS = [FIXTURE.CODER, FIXTURE.MANAGER] as const;

type ToolSet = (typeof TOOL_SETS)[number];

const TOP_TOOLS = 10;

const WINDOW_DAYS = 30;

type Size = readonly [tokens: number, chars: number];

export interface Point {
  readonly sha: string;
  readonly date: string;
  readonly pr: number | null;
  readonly title: string;
  readonly p: Record<Fixture, Size>;
  readonly t: Record<ToolSet, Size>;
  readonly tl: Record<ToolSet, Size>;
  readonly n: Record<ToolSet, number>;
  readonly top: Record<string, Size>;
  readonly withTask: readonly string[];
}

interface Jump {
  readonly delta: number;
  readonly sha: string;
  readonly pr: number | null;
  readonly title: string;
}

interface Growth {
  readonly name: string;
  readonly delta: number;
  readonly new: boolean;
}

export interface PageData {
  readonly points: readonly Point[];
  readonly top: readonly string[];
  readonly generatedAt: string;
  readonly agoDate: string;
  readonly agoFull: boolean;
  readonly ago: Point;
  readonly tokens: TokenMethod;
  readonly contrib: {
    readonly coder: Jump | null;
    readonly manager: Jump | null;
    readonly toolsCoder: Jump | null;
    readonly toolsManager: Jump | null;
    readonly toolGrowth: readonly Growth[];
  };
  readonly range: {
    readonly since: string;
    readonly commits: number;
    readonly stride: number;
    readonly skipped: number;
    readonly skippedRuns: number;
    readonly withTask: number;
  };
}

interface Measured {
  readonly sha: string;
  readonly prompts: Record<Fixture, string>;
  readonly tools: Record<Fixture, readonly RenderedTool[]>;
  readonly withTask: readonly string[];
}

function toolText(tool: RenderedTool): string {
  return JSON.stringify({
    name: tool.name,
    description: tool.description,
    input_schema: tool.input_schema,
  });
}

function measured(sweep: Sweep, index: number): Measured {
  const sha = sweep.shas[index];

  if (sha === undefined) throw new Error(`no commit at ${index}`);

  const rendered = Option.getOrThrowWith(
    readWhole(sweep.renderedPath(sha)),
    () => new Error(`${sha} did not render`),
  );

  const need = <T>(record: Readonly<Record<string, T>>, fixture: Fixture): T => {
    const value = record[fixture];

    if (value === undefined) throw new Error(`${sha} has no ${fixture}`);

    return value;
  };

  const pick = <T>(record: Readonly<Record<string, T>>): Record<Fixture, T> => ({
    [FIXTURE.CODER]: need(record, FIXTURE.CODER),
    [FIXTURE.CODER_MANAGED]: need(record, FIXTURE.CODER_MANAGED),
    [FIXTURE.MANAGER]: need(record, FIXTURE.MANAGER),
    [FIXTURE.CHIEF_OF_STAFF]: need(record, FIXTURE.CHIEF_OF_STAFF),
  });

  return {
    sha,
    prompts: pick(rendered.prompts),
    tools: pick(rendered.tools),
    withTask: rendered.withTask,
  };
}

interface CommitMeta {
  readonly sha: string;
  readonly date: string;
  readonly pr: number | null;
  readonly title: string;
}

function commitMeta(repo: string, shas: readonly string[]): Map<string, CommitMeta> {
  const lines = git(repo, "log", "--no-walk=unsorted", "--format=%H%x00%h%x00%cI%x00%s", ...shas)
    .split("\n")
    .filter((line) => line !== "");

  return new Map(
    lines.map((line) => {
      const [full = "", sha = "", date = "", subject = ""] = line.split("\0");
      const pr = /\(#(\d+)\)\s*$/.exec(subject)?.[1];

      return [
        full,
        {
          sha,
          date,
          pr: pr === undefined ? null : Number(pr),
          title: subject.replace(/\s*\(#\d+\)\s*$/, ""),
        },
      ] as const;
    }),
  );
}

function largestJump(
  points: readonly Point[],
  since: number,
  get: (point: Point) => number,
): Jump | null {
  const jumps = points.flatMap((point, index): Jump[] => {
    const before = points[index - 1];

    if (before === undefined || Date.parse(point.date) <= since) return [];

    return [{ delta: get(point) - get(before), sha: point.sha, pr: point.pr, title: point.title }];
  });

  const best = jumps.reduce<Jump | null>(
    (top, jump) => (top === null || jump.delta > top.delta ? jump : top),
    null,
  );

  return best !== null && best.delta > 0 ? best : null;
}

function toolsByName(entry: Measured, count: (text: string) => number): Map<string, Size> {
  const byName = new Map<string, Size>();

  for (const set of [FIXTURE.MANAGER, FIXTURE.CODER] as const) {
    for (const tool of entry.tools[set]) {
      const text = toolText(tool);
      byName.set(tool.name, [count(text), text.length]);
    }
  }

  return byName;
}

export async function pageData(options: {
  readonly repo: string;
  readonly sweep: Sweep;
  readonly since: string;
  readonly stride: number;
  readonly tokenCache: string;
  readonly now: Date;
}): Promise<PageData> {
  const { repo, sweep, since, stride, tokenCache, now } = options;
  const { digests, changes } = sweep;

  const firstWhole = [...digests.entries()]
    .flatMap(([index, digest]) => (isFailed(digest) ? [] : [index]))
    .sort((a, b) => a - b)[0];

  if (firstWhole === undefined) throw new Error("no commit in range rendered");

  const bounds = [...new Set([firstWhole, ...changes.filter((index) => index > firstWhole)])].sort(
    (a, b) => a - b,
  );

  const failedRuns = bounds
    .map((start, at) => [start, bounds[at + 1] ?? sweep.shas.length] as const)
    .filter(([start]) => isFailed(digests.get(start)));

  const skipped = failedRuns.reduce((sum, [start, end]) => sum + end - start, 0);
  const kept = bounds.filter((index) => !isFailed(digests.get(index)));
  const entries = kept.map((index) => measured(sweep, index));

  const texts: TokenText[] = entries.flatMap((entry) => [
    ...FIXTURES.map((fixture) => ({ text: entry.prompts[fixture], kind: TEXT_KIND.PROSE })),
    ...FIXTURES.flatMap((fixture) =>
      entry.tools[fixture].map((tool) => ({ text: toolText(tool), kind: TEXT_KIND.JSON })),
    ),
  ]);

  const counted: Counted = await countTokens(texts, tokenCache);
  const count = counted.of;

  const meta = commitMeta(
    repo,
    entries.map((entry) => entry.sha),
  );

  const toolSize = (entry: Measured, set: ToolSet, loadedOnly: boolean): Size =>
    entry.tools[set]
      .filter((tool) => tool.loaded || !loadedOnly)
      .map(toolText)
      .reduce<Size>((sum, text) => [sum[0] + count(text), sum[1] + text.length], [0, 0]);

  const last = entries.at(-1);

  if (last === undefined) throw new Error("no commit in range rendered");
  const headTools = toolsByName(last, count);

  const top = [...headTools.entries()]
    .sort((a, b) => b[1][0] - a[1][0])
    .slice(0, TOP_TOOLS)
    .map(([name]) => name);

  const points: Point[] = entries.map((entry) => {
    const info = meta.get(entry.sha);

    if (info === undefined) throw new Error(`no log for ${entry.sha}`);
    const byName = toolsByName(entry, count);

    const promptSize = (fixture: Fixture): Size => {
      const prompt = entry.prompts[fixture];

      return [count(prompt), prompt.length];
    };

    return {
      ...info,
      p: {
        [FIXTURE.CODER]: promptSize(FIXTURE.CODER),
        [FIXTURE.CODER_MANAGED]: promptSize(FIXTURE.CODER_MANAGED),
        [FIXTURE.MANAGER]: promptSize(FIXTURE.MANAGER),
        [FIXTURE.CHIEF_OF_STAFF]: promptSize(FIXTURE.CHIEF_OF_STAFF),
      },
      t: {
        [FIXTURE.CODER]: toolSize(entry, FIXTURE.CODER, false),
        [FIXTURE.MANAGER]: toolSize(entry, FIXTURE.MANAGER, false),
      },
      tl: {
        [FIXTURE.CODER]: toolSize(entry, FIXTURE.CODER, true),
        [FIXTURE.MANAGER]: toolSize(entry, FIXTURE.MANAGER, true),
      },
      n: {
        [FIXTURE.CODER]: entry.tools.coder.length,
        [FIXTURE.MANAGER]: entry.tools.manager.length,
      },
      top: Object.fromEntries(top.map((name) => [name, byName.get(name) ?? [0, 0]])),
      withTask: entry.withTask,
    };
  });

  const agoTime = now.getTime() - WINDOW_DAYS * 86_400_000;
  const agoIndex = points.findLastIndex((point) => Date.parse(point.date) <= agoTime);
  const ago = points[Math.max(0, agoIndex)];
  const agoEntry = entries[Math.max(0, agoIndex)];

  if (ago === undefined || agoEntry === undefined) throw new Error("no point to compare against");
  const agoTools = toolsByName(agoEntry, count);

  const toolGrowth = [...headTools.entries()]
    .map(([name, [tokens]]) => ({
      name,
      delta: tokens - (agoTools.get(name)?.[0] ?? 0),
      new: !agoTools.has(name),
    }))
    .sort((a, b) => b.delta - a.delta)
    .slice(0, 3);

  return {
    points,
    top,
    generatedAt: now.toISOString(),
    agoDate: agoIndex < 0 ? ago.date : new Date(agoTime).toISOString(),
    agoFull: agoIndex >= 0,
    ago,
    tokens: counted.method,
    contrib: {
      coder: largestJump(points, agoTime, (point) => point.p.coder[0]),
      manager: largestJump(points, agoTime, (point) => point.p.manager[0]),
      toolsCoder: largestJump(points, agoTime, (point) => point.t.coder[0]),
      toolsManager: largestJump(points, agoTime, (point) => point.t.manager[0]),
      toolGrowth,
    },
    range: {
      since,
      commits: sweep.shas.length - firstWhole,
      stride,
      skipped,
      skippedRuns: failedRuns.length,
      withTask: points.filter((point) => point.withTask.length > 0).length,
    },
  };
}
