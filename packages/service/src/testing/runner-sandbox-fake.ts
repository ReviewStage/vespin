import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { gunzipSync } from "node:zlib";
import {
  type ClaudeCodeConfig,
  ClaudeCodeConfigSchema,
  type CodexConfig,
  CodexConfigSchema,
  type CursorConfig,
  CursorConfigSchema,
  type GeminiConfig,
  GeminiConfigSchema,
  type InputLine,
  InputLineSchema,
  RUNNER_ENV,
  type RunnerConfig,
  RunnerConfigSchema,
} from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import { recordNativeHanded } from "@repo/database/models/agent-store";
import { acceptRunnerLine } from "@repo/database/models/runner-line-store";
import { agentTable } from "@repo/database/schemas/agent";
import { runnerLine } from "@repo/database/schemas/runner-line";
import {
  commandAnswered,
  commandLogsStreamed,
  commandRunStreamed,
  type FakeMounts,
  fakeDrives,
  sandboxDeleted,
  sandboxesListed,
  sandboxFound,
  sandboxListRefusal,
  sandboxStopRefusal,
  sandboxTagsRefusal,
  sessionAnswered,
  snapshotOf,
  vercelSandboxOver,
} from "@repo/sandbox/vercel/testing";
import type { UnparsedWireValue, WireValue } from "@repo/wire";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { and, asc, eq, isNull } from "drizzle-orm";
import { Effect, Layer, Option, Predicate, Schema } from "effect";
import { agentTag } from "../agents/agent-sandbox-open.js";
import { EXCESS_KEYS } from "../core.js";

const TEAM = "team_fixture";
const PROJECT = "prj_fixture";

const DEFAULT_USER = "ubuntu";

const DEFAULT_USER_READ = "id -un; id -gn";

const PRESERVE_ENV = "--preserve-env=";

export interface FakeSandbox {
  name: string;
  status: string;
  currentSessionId: string;
  tags: Record<string, string>;
  image: string | undefined;
  sourceSnapshotId?: string;
  deleted: boolean;
  timeout: number;
  resumedWith: number[];
  snapshotExpired?: boolean;
  createdAt: number;
  currentSnapshotId?: string;
  mounted?: FakeMounts | undefined;
}

export interface FakeCommand {
  readonly id: string;
  readonly sandboxSessionId: string;
  readonly user?: string;
  readonly agentId: string | undefined;
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string | undefined;
  readonly env: Readonly<Record<string, string>>;
  readonly sudo: boolean;
  policiesBeforeConfig?: number;
  stdin: string;
  exitCode: number | null;
  stderr?: string;
  recorded?: boolean;
}

interface FailedStdin {
  remaining: number;
  status: number;
  retryAfter?: number;
}

interface ReadCommand {
  readonly id: string;
  readonly exitCode: number | null;
  recorded?: boolean;
}

async function commandRead(
  command: ReadCommand,
  url: URL,
  init: RequestInit,
  hold: boolean,
  exits?: EventEmitter,
): Promise<Response> {
  const waits = url.searchParams.get("wait") === "true";

  if (waits && command.exitCode === null && hold) {
    assert.ok(init.signal, "a held read needs a reader that can give up");

    if (exits === undefined) await once(init.signal, "abort");
    else await once(exits, command.id, { signal: init.signal });

    if (command.exitCode === null) throw new Error("the reader gave up");
  }

  if (waits && command.exitCode !== null) command.recorded = true;
  const sessionId = /\/sessions\/([^/]+)\//u.exec(url.pathname)?.[1] ?? "";

  return Response.json(
    commandAnswered({
      id: command.id,
      sessionId,
      exitCode: command.recorded === true ? command.exitCode : null,
    }),
  );
}

function untar(archive: Uint8Array): Map<string, string> {
  const tar = gunzipSync(archive);
  const files = new Map<string, string>();
  let at = 0;

  while (at + 512 <= tar.length) {
    const name = tar
      .subarray(at, at + 100)
      .toString("utf8")
      .replace(/\0.*$/su, "");

    if (name === "") break;

    const prefix = tar
      .subarray(at + 345, at + 500)
      .toString("utf8")
      .replace(/\0.*$/su, "");

    const size = Number.parseInt(tar.subarray(at + 124, at + 136).toString("utf8"), 8);
    files.set(
      `/${prefix === "" ? "" : `${prefix}/`}${name}`,
      tar.subarray(at + 512, at + 512 + size).toString("utf8"),
    );
    at += 512 + Math.ceil(size / 512) * 512;
  }

  return files;
}

function asUserCommand(
  command: string,
  args: readonly string[],
  env: Readonly<Record<string, string>>,
) {
  const [quiet, flag, user, ...after] = args;
  const preserved = after[0]?.startsWith(PRESERVE_ENV) === true ? after[0] : undefined;

  const [dashes, shell, , script, , cwd, run = "", ...runArgs] =
    preserved === undefined ? after : after.slice(1);

  if (command !== "sudo" || quiet !== "-n" || flag !== "-u" || dashes !== "--") return undefined;

  if (shell !== "bash" || user === undefined || script === undefined || cwd === undefined) {
    return undefined;
  }

  const names = preserved?.slice(PRESERVE_ENV.length).split(",") ?? [];
  const kept = Object.fromEntries(Object.entries(env).filter(([name]) => names.includes(name)));

  return { user, cwd, env: kept, command: run, args: runArgs };
}

type Hooks = {
  onStart?: ((command: FakeCommand) => Promise<void>) | undefined;
  onStop?: ((sessionId: string) => Promise<void>) | undefined;
  onWrite?: ((files: ReadonlyMap<string, string>) => void) | undefined;
  runExit?: ((args: readonly string[]) => number) | undefined;
  runStdout?: ((args: readonly string[]) => string | undefined) | undefined;
  onRun?:
    | ((
        env: Readonly<Record<string, string>>,
        command: string,
        args: readonly string[],
      ) => Promise<void>)
    | undefined;
};

type StopsAt = { call?: ((rest: string) => boolean) | undefined };

export function runnerSandboxApi() {
  const sandboxes: FakeSandbox[] = [];

  const drives = fakeDrives((mountsIt) =>
    sandboxes.some((each) => !each.deleted && each.status === "running" && mountsIt(each.mounted)),
  );

  const failStdin: FailedStdin = { remaining: 0, status: 502 };

  const commands: FakeCommand[] = [];
  const uploads: Map<string, string>[] = [];
  const policies: { readonly session: string; readonly policy: unknown }[] = [];

  const runs: {
    readonly session: string;
    readonly args: readonly string[];
    readonly env: Readonly<Record<string, string>>;
    readonly policiesBefore: number;
  }[] = [];

  const failCommandReads = { remaining: 0 };
  const failPolicy = { remaining: 0 };
  const failStop = { remaining: 0 };
  const failCreate = { remaining: 0 };
  const holdPolicy = { remaining: 0 };
  const waits = { hold: false };
  const exits = new EventEmitter();

  const exit = (command: FakeCommand, code: number) => {
    command.exitCode = command.exitCode ?? code;
    exits.emit(command.id);
  };

  const idleStop = () => {
    for (const sandbox of sandboxes.filter((each) => each.status === "running")) {
      sandbox.status = "stopped";

      for (const command of commands.filter(
        (each) => each.sandboxSessionId === sandbox.currentSessionId,
      )) {
        command.exitCode = command.exitCode ?? 143;
      }
    }
  };

  const stopsAt: StopsAt = {};
  const snapshotting = { remaining: 0 };

  const hooks: Hooks = {};

  const snapshots: string[] = [];
  const goneSnapshots = new Set<string>();
  const snapshotExpirations = new Map<string, unknown>();
  let next = 0;

  const id = (prefix: string) => {
    next += 1;

    return `${prefix}_${next}`;
  };

  const sessionIds = randomUUID();
  const mintSession = () => id(`sbs_${sessionIds}`);

  const listed = (sandbox: FakeSandbox) => ({
    name: sandbox.name,
    status: sandbox.status,
    currentSessionId: sandbox.currentSessionId,
    tags: sandbox.tags,
    createdAt: sandbox.createdAt,
    timeout: sandbox.timeout,
    ...(sandbox.currentSnapshotId === undefined
      ? undefined
      : { currentSnapshotId: sandbox.currentSnapshotId }),
  });

  const respond = async (url: string, init: RequestInit): Promise<Response> => {
    const parsed = new URL(url);
    const path = parsed.pathname;
    const method = init.method ?? "GET";
    assert.equal(parsed.searchParams.get("teamId"), TEAM);
    const body = async () => JSON.parse(await new Response(init.body).text());

    if (method === "POST" && path === "/api/v3/sandboxes") {
      const asked = await body();
      assert.equal(asked.projectId, PROJECT);
      assert.ok(Predicate.isBoolean(asked.persistent));

      if (failCreate.remaining > 0) {
        failCreate.remaining -= 1;

        return Response.json({ error: { code: "not_found" } }, { status: 404 });
      }

      if (sandboxes.some((each) => !each.deleted && each.name === asked.name)) {
        return Response.json({ error: { code: "conflict" } }, { status: 409 });
      }

      const tagsRefused = sandboxTagsRefusal(asked.tags);

      if (tagsRefused !== undefined) return tagsRefused;
      const mounted = drives.mountsSent(asked);

      if (!drives.mountable(mounted)) {
        return Response.json({ error: { code: "not_found" } }, { status: 404 });
      }

      const source: string | undefined = asked.source?.snapshotId;

      if (source !== undefined && goneSnapshots.has(source)) {
        return Response.json({ error: { code: "snapshot_not_found" } }, { status: 410 });
      }

      const sandbox: FakeSandbox = {
        name: asked.name,
        status: "running",
        currentSessionId: mintSession(),
        tags: asked.tags,
        image: asked.image,
        ...(source === undefined ? undefined : { sourceSnapshotId: source }),
        ...(mounted === undefined ? undefined : { mounted }),
        deleted: false,
        createdAt: sandboxes.length + 1,
        timeout: asked.timeout,
        resumedWith: [],
      };

      sandboxes.push(sandbox);

      return Response.json(sandboxFound(listed(sandbox)));
    }

    if (method === "GET" && path === "/api/v2/sandboxes") {
      const refused = sandboxListRefusal(parsed);

      if (refused !== undefined) return refused;
      const [key, value] = (parsed.searchParams.get("tags") ?? "").split(":");

      const found = sandboxes.filter(
        (each) => !each.deleted && key !== undefined && each.tags[key] === value,
      );

      return Response.json(sandboxesListed(found.map(listed)));
    }

    const onDrive = await drives.answer(path, method, body);

    if (onDrive !== undefined) return onDrive;
    const named = /^\/api\/v2\/sandboxes\/([^/]+)$/u.exec(path);

    if (named !== null) {
      const name = decodeURIComponent(named[1] ?? "");

      const sandbox =
        sandboxes.find((each) => !each.deleted && each.name === name) ??
        sandboxes.find((each) => each.name === name);

      if (sandbox === undefined || sandbox.deleted) return new Response(null, { status: 404 });

      if (method === "PATCH") {
        const asked = await body();
        const tagsRefused = sandboxTagsRefusal(asked.tags);

        if (tagsRefused !== undefined) return tagsRefused;

        if (asked.tags !== undefined) sandbox.tags = asked.tags;

        if (asked.timeout !== undefined) sandbox.timeout = asked.timeout;

        return Response.json(sandboxDeleted(listed(sandbox)));
      }

      if (method === "DELETE") {
        sandbox.deleted = true;

        return Response.json(sandboxDeleted(listed(sandbox)));
      }

      const resuming = parsed.searchParams.get("resume") === "true";

      if (resuming && sandbox.status === "stopped" && sandbox.snapshotExpired === true) {
        return Response.json({ error: { code: "snapshot_not_found" } }, { status: 410 });
      }

      if (resuming && snapshotting.remaining > 0) {
        snapshotting.remaining -= 1;

        return Response.json(
          { error: { code: "sandbox_snapshotting", message: "Sandbox is being snapshotted." } },
          { status: 422 },
        );
      }

      if (resuming && (sandbox.status === "stopped" || sandbox.status === "stopping")) {
        sandbox.status = "running";
        sandbox.currentSessionId = mintSession();
        sandbox.resumedWith.push(sandbox.timeout);
      }

      return Response.json(sandboxFound(listed(sandbox)));
    }

    const session = /^\/api\/v2\/sandboxes\/sessions\/([^/]+)\/(.+)$/u.exec(path);
    assert.ok(session !== null, `an unexpected call: ${method} ${path}`);
    const [, sessionId = "", rest = ""] = session;

    if (rest === "stop") {
      const refused = sandboxStopRefusal(init);

      if (refused !== undefined) return refused;

      if (failStop.remaining > 0) {
        failStop.remaining -= 1;

        return Response.json(
          { error: { code: "bad_request", message: "The stop was refused." } },
          { status: 400 },
        );
      }

      await hooks.onStop?.(sessionId);

      for (const sandbox of sandboxes.filter((each) => each.currentSessionId === sessionId)) {
        sandbox.status = "stopped";
      }

      for (const command of commands.filter((each) => each.sandboxSessionId === sessionId)) {
        command.exitCode = command.exitCode ?? 143;
      }

      return Response.json(sessionAnswered({ id: sessionId, status: "stopped" }));
    }

    const current = sandboxes.find((each) => !each.deleted && each.currentSessionId === sessionId);

    if (current?.status === "running" && stopsAt.call?.(rest) === true) {
      stopsAt.call = undefined;
      current.status = "stopping";

      for (const command of commands.filter((each) => each.sandboxSessionId === sessionId)) {
        command.exitCode = command.exitCode ?? 143;
      }
    }

    if (current?.status === "stopping") {
      return Response.json(
        {
          error: {
            code: "sandbox_stopping",
            message: "Sandbox is stopping and no longer accepts commands.",
          },
        },
        { status: 422 },
      );
    }

    if (current?.status === "stopped") {
      return Response.json(
        {
          error: {
            code: "sandbox_stopped",
            message: "Sandbox has stopped execution and is no longer available",
          },
        },
        { status: 410 },
      );
    }

    if (rest === "snapshot") {
      const taking = sandboxes.find(
        (each) => !each.deleted && each.currentSessionId === sessionId && each.status === "running",
      );

      if (taking === undefined) return new Response(null, { status: 422 });
      const snapshot = id("snap");
      snapshots.push(snapshot);
      snapshotExpirations.set(snapshot, (await body()).expiration);
      taking.status = "stopped";
      taking.currentSnapshotId = snapshot;

      return Response.json({
        snapshot: snapshotOf({ id: snapshot, status: "created", sourceSessionId: sessionId }),
        ...sessionAnswered({ id: sessionId, status: "stopped" }),
      });
    }

    if (rest === "network-policy" && holdPolicy.remaining > 0) {
      holdPolicy.remaining -= 1;
      assert.ok(init.signal, "a held update needs a caller that can give up");
      await once(init.signal, "abort");
      throw new Error("the caller gave up");
    }

    if (rest === "network-policy" && failPolicy.remaining > 0) {
      failPolicy.remaining -= 1;

      return Response.json({ error: { code: "bad_request" } }, { status: 400 });
    }

    if (rest === "network-policy") {
      policies.push({ session: sessionId, policy: await body() });

      return Response.json(sessionAnswered({ id: sessionId, status: "running" }));
    }

    if (rest === "fs/write") {
      assert.equal(new Headers(init.headers).get("content-type"), "application/gzip");

      if (!Predicate.isString(init.body)) {
        const files = untar(new Uint8Array(await new Response(init.body).arrayBuffer()));
        uploads.push(files);
        hooks.onWrite?.(files);
      }

      return Response.json({});
    }

    if (rest === "fs/mkdir") return Response.json({});

    if (rest === "extend-timeout") {
      const extended = sandboxes.find(
        (each) => !each.deleted && each.currentSessionId === sessionId,
      );

      assert.ok(extended !== undefined, `an extension of no session: ${sessionId}`);
      extended.timeout += (await body()).duration;

      return Response.json(sessionAnswered({ id: sessionId, status: "running" }));
    }

    if (rest === "cmd") {
      const asked = await body();

      if (asked.wait === true) {
        await hooks.onRun?.(asked.env ?? {}, asked.command, asked.args);
        runs.push({
          session: sessionId,
          args: asked.args,
          env: asked.env ?? {},
          policiesBefore: policies.length,
        });
        const exitCode = hooks.runExit?.(asked.args) ?? 0;

        const stdout =
          asked.args[1] === DEFAULT_USER_READ
            ? `${DEFAULT_USER}\n${DEFAULT_USER}\n`
            : (hooks.runStdout?.(asked.args) ?? "");

        return commandRunStreamed({ id: id("cmd"), sessionId }, { exitCode, stdout, stderr: "" });
      }

      assert.equal(asked.attachStdin, true);
      const asUser = asUserCommand(asked.command, asked.args, asked.env ?? {});

      const command: FakeCommand = {
        id: id("cmd"),
        sandboxSessionId: sessionId,
        ...(asUser === undefined ? undefined : { user: asUser.user }),
        agentId: agentTag(
          sandboxes.find((sandbox) => sandbox.currentSessionId === sessionId)?.tags,
        ),
        command: asUser?.command ?? asked.command,
        args: asUser?.args ?? asked.args,
        cwd: asUser?.cwd ?? asked.cwd,
        env: asUser?.env ?? asked.env,
        sudo: asked.sudo,
        stdin: "",
        exitCode: null,
      };

      commands.push(command);
      await hooks.onStart?.(command);

      return Response.json(commandAnswered({ id: command.id, sessionId, exitCode: null }));
    }

    const commandCall = /^cmd\/([^/]+)(\/stdin|\/kill|\/logs)?$/u.exec(rest);
    assert.ok(commandCall !== null, `an unexpected call: ${method} ${path}`);
    const command = commands.find((each) => each.id === commandCall[1]);

    if (command === undefined) return new Response(null, { status: 404 });

    if (commandCall[2] === "/kill") {
      command.exitCode = command.exitCode ?? 143;

      return Response.json(
        commandAnswered({ id: command.id, sessionId, exitCode: command.exitCode }),
      );
    }

    if (commandCall[2] === "/logs") return commandLogsStreamed(command.stderr ?? "");

    if (commandCall[2] === "/stdin") {
      if (command.exitCode !== null) {
        return Response.json(
          { error: { code: "command_not_found_or_exited", message: "the command exited" } },
          { status: 404 },
        );
      }

      const asked = await body();

      if (asked.data !== undefined && failStdin.remaining > 0) {
        failStdin.remaining -= 1;

        return Response.json(
          { error: { code: "stdin_refused", message: "the command's stdin was refused" } },
          {
            status: failStdin.status,
            ...(failStdin.retryAfter === undefined
              ? undefined
              : { headers: { "Retry-After": String(failStdin.retryAfter) } }),
          },
        );
      }

      if (asked.data !== undefined) {
        command.policiesBeforeConfig ??= policies.length;
        const bytes = Buffer.from(command.stdin, "utf8");
        const data = Buffer.from(asked.data, "base64");
        command.stdin = Buffer.concat([bytes.subarray(0, asked.offset), data]).toString("utf8");
      }

      return Response.json(
        commandAnswered(
          {
            id: command.id,
            sessionId,
            exitCode: command.recorded === true ? command.exitCode : null,
          },
          Buffer.byteLength(command.stdin),
        ),
      );
    }

    if (failCommandReads.remaining > 0) {
      failCommandReads.remaining -= 1;

      return Response.json({ error: { code: "bad_request" } }, { status: 400 });
    }

    return commandRead(command, parsed, init, waits.hold, exits);
  };

  const policyAtConfig = (command: FakeCommand | undefined) =>
    command?.policiesBeforeConfig === undefined
      ? undefined
      : policies
          .slice(0, command.policiesBeforeConfig)
          .findLast((each) => each.session === command.sandboxSessionId)?.policy;

  return {
    layer: Layer.provideMerge(vercelSandboxOver(respond), fakeHttpClientLayer(respond)),
    respond,
    policyAtConfig,
    sandboxes,
    drives: drives.drives,
    mountedAt: (sandbox: FakeSandbox | undefined, at: string) =>
      drives.mountedAt(sandbox?.mounted, at),
    commands,
    snapshots,
    goneSnapshots,
    snapshotExpirations,
    uploads,
    policies,
    runs,
    failStdin,
    failCommandReads,
    failPolicy,
    failStop,
    failCreate,
    holdPolicy,
    waits,
    exit,
    idleStop,
    stopsAt,
    snapshotting,
    hooks,
  };
}

const WHOLE = { onExcessProperty: EXCESS_KEYS.REFUSE } as const;
const decodeRunnerConfig = Schema.decodeUnknownSync(RunnerConfigSchema);
const decodeClaudeCodeConfig = Schema.decodeUnknownSync(ClaudeCodeConfigSchema);
const decodeCodexConfig = Schema.decodeUnknownSync(CodexConfigSchema);
const decodeCursorConfig = Schema.decodeUnknownSync(CursorConfigSchema);
const decodeGeminiConfig = Schema.decodeUnknownSync(GeminiConfigSchema);
const decodeInputLine = Schema.decodeUnknownSync(InputLineSchema);

export const readRunnerConfig = (input: UnparsedWireValue): RunnerConfig =>
  decodeRunnerConfig(input, WHOLE);

export const readClaudeCodeConfig = (input: UnparsedWireValue): ClaudeCodeConfig =>
  decodeClaudeCodeConfig(input, WHOLE);

export const readCodexConfig = (input: UnparsedWireValue): CodexConfig =>
  decodeCodexConfig(input, WHOLE);

export const readCursorConfig = (input: UnparsedWireValue): CursorConfig =>
  decodeCursorConfig(input, WHOLE);

export const readGeminiConfig = (input: UnparsedWireValue): GeminiConfig =>
  decodeGeminiConfig(input, WHOLE);

export const readInputLine = (input: UnparsedWireValue): InputLine => decodeInputLine(input, WHOLE);

function linesOf(command: FakeCommand | undefined): WireValue[] {
  assert.ok(command !== undefined);

  return command.stdin
    .split("\n")
    .filter((text) => text !== "")
    .map((text): WireValue => JSON.parse(text));
}

export const launchLines = (command: FakeCommand | undefined) =>
  Effect.gen(function* () {
    assert.ok(command?.agentId !== undefined);
    const [first, ...stdin] = linesOf(command);
    const config = readRunnerConfig(first);
    const db = yield* Database;

    const queued = yield* db
      .select({ text: runnerLine.text })
      .from(runnerLine)
      .where(
        and(eq(runnerLine.agentId, command.agentId), eq(runnerLine.launch, config.firstSequence)),
      )
      .orderBy(asc(runnerLine.seq));

    return [first, ...stdin, ...queued.map((row): WireValue => JSON.parse(row.text))];
  });

export const launchRead = <Config>(
  command: FakeCommand | undefined,
  readConfig: (input: UnparsedWireValue) => Config,
) =>
  Effect.map(launchLines(command), ([config, ...lines]) => ({
    config: readConfig(config),
    lines: lines.map(readInputLine),
  }));

type StdinRead<Config> = { readonly config: Config; readonly lines: readonly InputLine[] };

export function stdinRead<Config>(
  command: FakeCommand | undefined,
  readConfig: (input: UnparsedWireValue) => Config,
): StdinRead<Config> {
  const [config, ...lines] = linesOf(command);

  return { config: readConfig(config), lines: lines.map(readInputLine) };
}

export const runnerTook = (agentId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const waiting = yield* db
      .select({
        lineId: runnerLine.lineId,
        userId: runnerLine.userId,
        conversationId: agentTable.conversationId,
      })
      .from(runnerLine)
      .innerJoin(agentTable, eq(agentTable.id, runnerLine.agentId))
      .where(and(eq(runnerLine.agentId, agentId), isNull(runnerLine.acceptedAt)))
      .orderBy(asc(runnerLine.seq));

    for (const line of waiting) {
      if (line.lineId === null) continue;
      const handed = yield* acceptRunnerLine(line.userId, agentId, line.lineId);

      if (Option.isSome(handed)) yield* recordNativeHanded(line, handed.value);
    }

    yield* db
      .update(runnerLine)
      .set({ acceptedAt: new Date(0) })
      .where(and(eq(runnerLine.agentId, agentId), isNull(runnerLine.acceptedAt)));
  });

type SentPolicy =
  | string
  | {
      readonly allow: Readonly<
        Record<
          string,
          readonly {
            readonly match?: {
              readonly headers?: readonly {
                readonly key: { readonly exact: string };
                readonly value: { readonly exact: string };
              }[];
            };
            readonly transform: readonly { readonly headers: Readonly<Record<string, string>> }[];
          }[]
        >
      >;
    };

function swappedBearer(
  sent: SentPolicy | undefined,
  host: string,
  placeholder: string | undefined,
): string | undefined {
  if (sent === undefined || Predicate.isString(sent) || placeholder === undefined) return undefined;

  const swap = (sent.allow[host] ?? []).find((rule) =>
    (rule.match?.headers ?? []).some(
      (header) =>
        header.key.exact === "authorization" && header.value.exact === `Bearer ${placeholder}`,
    ),
  );

  const set = swap?.transform[0]?.headers.authorization;

  return set?.startsWith("Bearer ") ? set.slice("Bearer ".length) : undefined;
}

export function launchBearer(
  api: ReturnType<typeof runnerSandboxApi>,
  command: FakeCommand | undefined,
  host: string,
): string | undefined {
  // SAFETY: the policy is the body the API was sent, Vercel's network policy as the adapter spells it.
  const sent = api.policyAtConfig(command) as SentPolicy | undefined;

  return swappedBearer(sent, host, command?.env[RUNNER_ENV.BEARER]);
}
