import { readdirSync } from "node:fs";
import path from "node:path";
import { expect, it } from "@effect/vitest";
import { getOpenAPIMeta } from "@orpc/openapi";
import type { TestTenant } from "@repo/database/testing";
import { hostedContract } from "@repo/features/contract";
import type { UnparsedWireValue, WireValue } from "@repo/wire";
import { Effect, Schema } from "effect";
import { type ServedTool, TOOL_CATALOG } from "../agents/tool-catalog/catalog.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { MEMBER_MCP_TOOLS } from "../member-mcp/tools.js";
import { encodedCases } from "./contract-cases.js";
import { INPUTS_NO_SCHEMA_SAYS, SCHEMAS_OF_HANDLER } from "./isolation-cases.js";
import { INPUT_IDS, INPUT_VALUES, PATH_IDS } from "./isolation-names.js";
import {
  copiedKeys,
  IsolationTenants,
  isolationTenants,
  type OpenCaller,
  openCaller,
  restoreRows,
  type StoredRow,
  storedRows,
} from "./isolation-tenants.js";
import {
  AGENT_TOOLS,
  MEMBER_TOOLS,
  openAgentToolCaller,
  openToolCaller,
} from "./isolation-tools.js";
import { MOST_UNREACHED, UNREACHED } from "./isolation-unreached.js";

export const FAMILY = {
  ACCOUNT: ["account", "admin", "billing", "later", "mediaComments"],
  AGENTS: ["agents", "agentPullRequests", "agentFollowers", "automations", "managerMembers"],
  INBOX: ["inbox", "messages", "descriptionComments", "pageComments"],
  LIVE: ["live"],
  TASKS: ["tasks", "taskFiles", "pullRequests", "github", "workspaceSandboxSetup"],
} as const;

const CLAIMED: ReadonlySet<string> = new Set(Object.values(FAMILY).flat());

interface Procedure {
  readonly name: string;
  readonly path: readonly [resource: string, procedure: string];
  readonly input: Schema.Top | undefined;
  readonly segments: ReadonlyMap<string, string>;
  readonly open: OpenCaller;
}

const PROCEDURES: readonly Procedure[] = Object.entries(hostedContract).flatMap(
  ([resource, procedures]) =>
    Object.entries(procedures).map(([name, procedure]) => {
      const route = getOpenAPIMeta(procedure)?.path ?? "";
      const input = procedure["~orpc"].inputSchemas?.[0];

      if (input !== undefined && !Schema.isSchema(input))
        throw new Error(`Read ${resource}.${name}'s own kind of schema in write-isolation.ts.`);

      return {
        name: `${resource}.${name}`,
        path: [resource, name] as const,
        input,
        segments: new Map(
          [...route.matchAll(/([^/]+)\/\{([^}]+)\}/g)].map(([, segment = "", name = ""]) => [
            name,
            segment,
          ]),
        ),
        open: openCaller,
      };
    }),
);

const TOOLS: readonly Procedure[] = MEMBER_MCP_TOOLS.map(({ name, input }) => ({
  name: `${MEMBER_TOOLS}.${name}`,
  path: [MEMBER_TOOLS, name],
  input,
  segments: new Map(),
  open: openToolCaller,
}));

const AGENT_TOOL_FILES = Array.from(
  { length: 13 },
  (_, index) => `write-isolation-agent-tools-${index + 1}.test.ts`,
);

const SLOW_AGENT_TOOL_CI_SECONDS: Partial<Record<ServedTool, number>> = {
  update_task: 37,
  start_agent: 34,
  inbox_list_threads: 29,
  save_automation: 26,
  chat_send: 24,
  read_agent: 20,
  list_agents: 16,
  create_task: 15,
  edit_run_action: 15,
  update_comment: 15,
  message_agent: 13,
  read_comments: 13,
  read_agent_changes: 12,
  computer: 10,
  inbox_post: 10,
  list_tasks: 10,
  update_agent: 10,
  create_manager: 9,
  reply_to_comment: 9,
  post_pull_request_evidence: 8,
};

const OTHER_AGENT_TOOL_CI_SECONDS = 2;

const TOOLS_OF_AGENTS = [...TOOL_CATALOG.values()].map(({ name, input }) => ({
  name: `${AGENT_TOOLS}.${name}`,
  path: [AGENT_TOOLS, name] as const,
  input,
  segments: new Map<string, string>(),
  open: openAgentToolCaller,
  seconds: SLOW_AGENT_TOOL_CI_SECONDS[name] ?? OTHER_AGENT_TOOL_CI_SECONDS,
}));

function agentToolsByFile(): ReadonlyMap<string, readonly Procedure[]> {
  const files = AGENT_TOOL_FILES.map((file) => {
    const tools: Procedure[] = [];

    return { file, seconds: 0, tools };
  });

  for (const tool of TOOLS_OF_AGENTS.toSorted((a, b) => b.seconds - a.seconds)) {
    const lightest = files.reduce((least, each) => (each.seconds < least.seconds ? each : least));
    lightest.seconds += tool.seconds;
    lightest.tools.push(tool);
  }

  return new Map(files.map(({ file, tools }) => [file, tools]));
}

const UUIDS = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;

const NAMES_AN_ID = /(?:^i|I)ds?$/;

const isClean = (words: Iterable<string>, text: string) =>
  [...words].every((word) => !text.includes(word));

interface Failure {
  readonly tenant: string;
  readonly ask: string;
  readonly status: number;
  readonly text: string;
  readonly told: readonly string[];
}

interface Holding {
  readonly tenant: TestTenant;
  readonly rows: readonly StoredRow[];
}

const readHoldings = Effect.gen(function* () {
  const { one, two, wordsOfTwo } = yield* IsolationTenants;
  const standing = yield* storedRows;
  const ofOne = standing.filter(({ text }) => isClean(wordsOfTwo, text));
  const ofTwo = standing.filter(({ text }) => !isClean(wordsOfTwo, text));
  const idsOfOne = new Set(ofOne.flatMap(({ text }) => text.match(UUIDS) ?? []));
  const idsOfTwo = ofTwo.flatMap(({ text }) => text.match(UUIDS) ?? []);

  return {
    standing,
    one: { tenant: one, rows: ofOne },
    two: { tenant: two, rows: ofTwo },
    words: new Set([...wordsOfTwo, ...idsOfTwo.filter((id) => !idsOfOne.has(id))]),
  };
});

function valuesAt({ rows }: Holding, sources: readonly (readonly [string, string])[]) {
  const held = sources.flatMap(([table, column]) =>
    rows.filter((row) => row.table === table).map(({ text }) => JSON.parse(text)[column]),
  );

  return [...new Set<WireValue>(held)].filter((value) => value !== null && value !== undefined);
}

function asksOf(
  { name: procedure, path: [resource], input, segments }: Procedure,
  caller: TestTenant,
  holderOf: (name: string) => Holding,
) {
  const ids = new Set<string>();

  if (input === undefined) return { ids, asks: [undefined] };

  const named = (name: string) => {
    if (resource === "live" && name === "userId") return [caller.userId];
    const segment = segments.get(name);

    const values =
      INPUT_VALUES.get(`${procedure}.${name}`) ?? INPUT_VALUES.get(`${resource}.${name}`);

    if (values !== undefined) return values;

    const sources =
      INPUT_IDS.get(`${procedure}.${name}`) ??
      (segment === undefined ? undefined : PATH_IDS.get(segment)) ??
      INPUT_IDS.get(`${resource}.${name}`) ??
      INPUT_IDS.get(name);

    if (sources === undefined) {
      const known = INPUT_VALUES.get(name);

      if (known === undefined && (segment !== undefined || NAMES_AN_ID.test(name)))
        throw new Error(`Name what ${procedure}'s ${name} holds in isolation-names.ts.`);

      return known;
    }

    const held = valuesAt(holderOf(name), sources);

    if (held.length === 0) throw new Error(`Seed a row for ${procedure}'s ${name} to name.`);
    ids.add(name);

    return held;
  };

  const written = INPUTS_NO_SCHEMA_SAYS.get(procedure)?.(holderOf(procedure).tenant, caller);

  const schemas = SCHEMAS_OF_HANDLER.get(procedure) ?? [input];

  return {
    ids,
    asks: [
      ...(written === undefined ? [] : [written]),
      ...schemas.flatMap((schema) => encodedCases(schema, named)),
    ],
  };
}

const ANSWERS_WHAT_IT_KEPT: ReadonlySet<string> = new Set([
  "workspaceSandboxSetup.putRunActions",
  "memberTools.edit_run_action",
  "agentTools.edit_run_action",
  "agentTools.edit_sandbox_setup",
]);

const worded = (input: UnparsedWireValue) => JSON.stringify(input) ?? "";

const isServerFailure = (status: number) => status === HOSTED_HTTP_STATUS.INTERNAL_ERROR;

const MOST_ATTACKS_TIMEOUT_MS = 80_000;

const provesIsolation = (procedure: Procedure) =>
  Effect.gen(function* () {
    const { standing, one, two, words } = yield* readHoldings;
    const keys = yield* copiedKeys;
    const restored = Effect.andThen(restoreRows(standing), keys.restore);
    const call = yield* procedure.open;
    const { ids, asks } = asksOf(procedure, one.tenant, () => two);
    expect(asks, `${procedure.name} has no input to send`).not.toHaveLength(0);

    const mixed =
      ids.size < 2
        ? []
        : [...ids].flatMap(
            (id) => asksOf(procedure, one.tenant, (name) => (name === id ? two : one)).asks,
          );

    const attacks = new Map([...asks, ...mixed].map((input) => [worded(input), input]));
    const typed = [...attacks.keys()].some((ask) => ask.includes(two.tenant.repository));
    const read = (text: string) => (typed ? text.replaceAll(two.tenant.repository, "") : text);
    const failures: Failure[] = [];

    for (const [ask, input] of attacks) {
      const { status, text } = yield* call(one.tenant, procedure.path, input);
      const said = ANSWERS_WHAT_IT_KEPT.has(procedure.name) ? read(text) : text;
      const told = [...words].filter((word) => said.includes(word) && !ask.includes(word));

      if (told.length > 0 || isServerFailure(status))
        failures.push({ tenant: one.tenant.mark, ask, status, text, told });
    }

    const after = yield* storedRows;
    const keyOf = ({ table, text }: StoredRow) => `${table} ${text}`;
    const before = new Set(standing.map(keyOf));
    const now = new Set(after.map(keyOf));
    const changed = two.rows.map(keyOf).filter((row) => !now.has(row));

    const planted = after
      .map(keyOf)
      .filter((row) => !before.has(row) && !isClean(words, read(row)));

    yield* restored;
    let isReached = false;

    for (const input of asksOf(procedure, two.tenant, () => two).asks) {
      const { status, text } = yield* call(two.tenant, procedure.path, input);

      if (isServerFailure(status))
        failures.push({ tenant: two.tenant.mark, ask: worded(input), status, text, told: [] });
      yield* restored;
      isReached = status < HOSTED_HTTP_STATUS.BAD_REQUEST;

      if (isReached) break;
    }

    expect({ failures, changed, planted }).toEqual({ failures: [], changed: [], planted: [] });
    expect(isReached, `${procedure.name} answers its owner, as UNREACHED says it cannot`).toBe(
      !UNREACHED.has(procedure.name),
    );
  });

function register(procedures: readonly Procedure[]) {
  it.layer(isolationTenants, { excludeTestServices: true })(
    "a member of tenant one naming tenant two's rows",
    (it) => {
      for (const procedure of procedures) {
        it.effect(
          `${procedure.name} reads and changes none of them`,
          () => provesIsolation(procedure),
          MOST_ATTACKS_TIMEOUT_MS,
        );
      }
    },
  );
}

export function provesFamily(family: readonly string[]) {
  register(PROCEDURES.filter(({ path: [resource] }) => family.includes(resource)));
}

export function provesMemberTools(part: number, parts: number) {
  register(TOOLS.filter((_, index) => index % parts === part));
}

export function provesAgentTools(testUrl: string) {
  const file = path.basename(testUrl);
  const tools = agentToolsByFile().get(file);

  if (tools === undefined) throw new Error(`Count ${file} in AGENT_TOOL_FILES.`);
  register(tools);
}

export function provesEveryOtherFamily() {
  register(PROCEDURES.filter(({ path: [resource] }) => !CLAIMED.has(resource)));

  it("the agent tool files on disk are the ones the whole catalog is dealt to", () => {
    const onDisk = readdirSync(new URL("../orpc/__tests__/", import.meta.url)).filter((file) =>
      file.startsWith("write-isolation-agent-tools-"),
    );

    const dealt = [...agentToolsByFile().values()].flat().map(({ path: [, name] }) => name);

    expect(onDisk.toSorted()).toEqual(AGENT_TOOL_FILES.toSorted());
    expect(dealt.toSorted()).toEqual([...TOOL_CATALOG.keys()].toSorted());
  });

  it("UNREACHED names only procedures the router registers, and never more than it did", () => {
    const registered = new Set(
      [...PROCEDURES, ...TOOLS, ...TOOLS_OF_AGENTS].map(({ name }) => name),
    );

    expect([...UNREACHED].filter((name) => !registered.has(name))).toEqual([]);
    expect([...INPUTS_NO_SCHEMA_SAYS.keys()].filter((name) => !registered.has(name))).toEqual([]);
    expect([...SCHEMAS_OF_HANDLER.keys()].filter((name) => !registered.has(name))).toEqual([]);
    expect(UNREACHED.size).toBeLessThanOrEqual(MOST_UNREACHED);
  });
}
