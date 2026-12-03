import { readFile } from "node:fs/promises";
import type {
  HookCallback,
  HookCallbackMatcher,
  HookEvent,
  SDKMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { Predicate } from "effect";
import { type CodexNotification, RUNNER_EVENT, type RunnerOutOfMemory } from "./protocol.js";

const SIGKILL_EXIT = 137;

const OOM_KILL_COUNTS = ["/sys/fs/cgroup/memory.events", "/proc/vmstat"] as const;

const MEMORY_MAX = "/sys/fs/cgroup/memory.max";
const MEMINFO = "/proc/meminfo";

const GIB = 1024 ** 3;
const KIB = 1024;

const CLAUDE_CODE_EXIT = /^Exit code (\d+)/;

const CLAUDE_CODE_BASH = "Bash";

const HOOK_EVENT = {
  PRE_TOOL_USE: "PreToolUse",
  POST_TOOL_USE: "PostToolUse",
  POST_TOOL_USE_FAILURE: "PostToolUseFailure",
} as const satisfies Record<string, HookEvent>;

const CODEX_COMMAND = {
  STARTED: "item/started",
  COMPLETED: "item/completed",
  ITEM: "commandExecution",
} as const;

const AGENT_ADVICE =
  "The kernel killed this command for using more memory than the sandbox has. Run it again with less parallelism (fewer workers, jobs, or threads), or on less at once, rather than unchanged.";

function countIn(text: string, key: string): number | undefined {
  const line = text.split("\n").find((entry) => entry.startsWith(`${key} `));

  const said = line
    ?.slice(key.length + 1)
    .trim()
    .split(/\s+/)[0];

  const count = said === undefined || said === "" ? Number.NaN : Number(said);

  return Number.isFinite(count) ? count : undefined;
}

async function readText(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return undefined;
  }
}

export interface MemoryReadings {
  readonly kills: () => Promise<number | undefined>;
  readonly memoryBytes: () => Promise<number | undefined>;
}

interface CommandMemoryRun {
  readonly exitCode: number | undefined;
  readonly killsBefore: number | undefined;
  readonly killsAfter: number | undefined;
  readonly memoryBytes: number | undefined;
}

export interface ClaudeCodeMemoryWatch {
  readonly hooks: {
    readonly PreToolUse: HookCallbackMatcher[];
    readonly PostToolUse: HookCallbackMatcher[];
    readonly PostToolUseFailure: HookCallbackMatcher[];
  };
  readonly annotate: (message: SDKMessage) => Annotated<SDKMessage>;
}

export interface Annotated<M> {
  readonly killed: readonly RunnerOutOfMemory[];
  readonly message: M;
}

async function oomKills(): Promise<number | undefined> {
  for (const path of OOM_KILL_COUNTS) {
    const text = await readText(path);
    const count = text === undefined ? undefined : countIn(text, "oom_kill");

    if (count !== undefined) return count;
  }

  return undefined;
}

async function sandboxMemoryBytes(): Promise<number | undefined> {
  const limit = Number((await readText(MEMORY_MAX))?.trim());

  if (Number.isFinite(limit) && limit > 0) return limit;
  const total = countIn((await readText(MEMINFO)) ?? "", "MemTotal:");

  return total === undefined ? undefined : total * KIB;
}

function claudeCodeExitCode(error: string): number | undefined {
  const match = CLAUDE_CODE_EXIT.exec(error);

  return match === null ? undefined : Number(match[1]);
}

interface OutOfMemoryKill {
  readonly line: string;
  readonly memoryGb: number | undefined;
}

function outOfMemoryKill(run: CommandMemoryRun): OutOfMemoryKill | undefined {
  const { exitCode, killsBefore, killsAfter, memoryBytes } = run;

  if (exitCode !== SIGKILL_EXIT || killsBefore === undefined || killsAfter === undefined) {
    return undefined;
  }

  if (killsAfter <= killsBefore) return undefined;

  const memoryGb = memoryBytes === undefined ? undefined : Math.round(memoryBytes / GIB);

  return memoryGb === undefined
    ? { line: "Killed: the sandbox ran out of memory", memoryGb }
    : { line: `Killed: the sandbox ran out of memory (${memoryGb} GB)`, memoryGb };
}

function killedEvent(callId: string, kill: OutOfMemoryKill): readonly RunnerOutOfMemory[] {
  return kill.memoryGb === undefined
    ? []
    : [{ type: RUNNER_EVENT.OUT_OF_MEMORY, callId, memoryGb: kill.memoryGb }];
}

function outOfMemoryContext(line: string): string {
  return `${line}. ${AGENT_ADVICE}`;
}

const MACHINE_READINGS: MemoryReadings = { kills: oomKills, memoryBytes: sandboxMemoryBytes };

export function claudeCodeMemoryWatch(
  readings: MemoryReadings = MACHINE_READINGS,
): ClaudeCodeMemoryWatch {
  const began = new Map<string, number | undefined>();
  const kills = new Map<string, OutOfMemoryKill>();

  const onBegin: HookCallback = async (hook) => {
    if (hook.hook_event_name === HOOK_EVENT.PRE_TOOL_USE)
      began.set(hook.tool_use_id, await readings.kills());

    return { continue: true };
  };

  const onEnd: HookCallback = async (hook) => {
    if (hook.hook_event_name === HOOK_EVENT.POST_TOOL_USE) began.delete(hook.tool_use_id);

    if (hook.hook_event_name !== HOOK_EVENT.POST_TOOL_USE_FAILURE) return { continue: true };
    const killsBefore = began.get(hook.tool_use_id);
    began.delete(hook.tool_use_id);

    const kill = outOfMemoryKill({
      exitCode: claudeCodeExitCode(hook.error),
      killsBefore,
      killsAfter: killsBefore === undefined ? undefined : await readings.kills(),
      memoryBytes: await readings.memoryBytes(),
    });

    if (kill === undefined) return { continue: true };
    kills.set(hook.tool_use_id, kill);

    return {
      continue: true,
      hookSpecificOutput: {
        hookEventName: HOOK_EVENT.POST_TOOL_USE_FAILURE,
        additionalContext: outOfMemoryContext(kill.line),
      },
    };
  };

  const annotate = (message: SDKMessage): Annotated<SDKMessage> => {
    if (message.type !== "user" || kills.size === 0) return { killed: [], message };
    const { content } = message.message;

    if (Predicate.isString(content)) return { killed: [], message };
    const killed: RunnerOutOfMemory[] = [];

    const blocks = content.map((block) => {
      if (block.type !== "tool_result") return block;
      const kill = kills.get(block.tool_use_id);

      if (kill === undefined) return block;
      kills.delete(block.tool_use_id);
      killed.push(...killedEvent(block.tool_use_id, kill));
      const { line } = kill;
      const said = block.content;

      if (said === undefined || Predicate.isString(said)) {
        return { ...block, content: said === undefined ? line : `${said}\n${line}` };
      }

      return { ...block, content: [...said, { type: "text" as const, text: line }] };
    });

    return { killed, message: { ...message, message: { ...message.message, content: blocks } } };
  };

  const matching = (hook: HookCallback): HookCallbackMatcher[] => [
    { matcher: CLAUDE_CODE_BASH, hooks: [hook] },
  ];

  return {
    hooks: {
      PreToolUse: matching(onBegin),
      PostToolUse: matching(onEnd),
      PostToolUseFailure: matching(onEnd),
    },
    annotate,
  };
}

export function codexMemoryWatch(
  readings: MemoryReadings = MACHINE_READINGS,
): (notification: CodexNotification) => Promise<Annotated<CodexNotification>> {
  const began = new Map<string, number | undefined>();

  return async (notification) => {
    if (
      notification.method === CODEX_COMMAND.STARTED &&
      notification.params.item.type === CODEX_COMMAND.ITEM
    ) {
      began.set(notification.params.item.id, await readings.kills());

      return { killed: [], message: notification };
    }

    if (notification.method !== CODEX_COMMAND.COMPLETED)
      return { killed: [], message: notification };
    const { item } = notification.params;

    if (item.type !== CODEX_COMMAND.ITEM || !began.has(item.id)) {
      return { killed: [], message: notification };
    }

    const killsBefore = began.get(item.id);
    began.delete(item.id);

    const kill = outOfMemoryKill({
      exitCode: item.exitCode ?? undefined,
      killsBefore,
      killsAfter: killsBefore === undefined ? undefined : await readings.kills(),
      memoryBytes: await readings.memoryBytes(),
    });

    if (kill === undefined) return { killed: [], message: notification };
    const said = item.aggregatedOutput ?? "";
    const aggregatedOutput = said === "" ? kill.line : `${said.replace(/\n$/, "")}\n${kill.line}`;

    return {
      killed: killedEvent(item.id, kill),
      message: {
        ...notification,
        params: { ...notification.params, item: { ...item, aggregatedOutput } },
      },
    };
  };
}
