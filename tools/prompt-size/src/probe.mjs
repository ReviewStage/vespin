import { writeFileSync } from "node:fs";

const REPOSITORY_MODEL = "@repo/database/models/agent-repositories";
const errors = [];

async function load(specifier) {
  try {
    return await import(specifier);
  } catch (error) {
    errors.push(`import ${specifier}: ${String(error).slice(0, 300)}`);

    return {};
  }
}

const instructions = await load("./agents/coder-host/instructions.js");
const catalog = await load("./agents/tool-catalog/catalog.js");
const agentRepositories = await import(REPOSITORY_MODEL).catch(() => ({}));
const gates = await load("./agents/tool-catalog/gates.js");
const checkout = await load("./agents/coder-host/checkout.js");
const protocol = await load("@repo/agent-runner/protocol");
const { Option } = await load("effect");

const NEVER_OPEN_GATES = ["wakeup", "private-manager"];
const NO_TASK_THROW = "works on no task";

const allGates = Object.values(gates.TOOL_GATE ?? {}).filter(
  (gate) => !NEVER_OPEN_GATES.includes(gate),
);

const except = (...closed) => allGates.filter((gate) => !closed.includes(gate));

const experiments = new Proxy(
  {},
  {
    get: (_target, key) => (String(key).endsWith("On") ? true : undefined),
    has: () => true,
    ownKeys: () => [],
  },
);

const TASK_ID = "00000000-0000-4000-8000-0000000000aa";
const REPOSITORY = "acme/app";

const REPOSITORIES = agentRepositories.besideOwn
  ? [{ repository: REPOSITORY, baseBranch: "main", headBranch: null, pullRequest: null }]
  : [REPOSITORY];

const BASE = {
  id: "00000000-0000-4000-8000-000000000001",
  userId: "user_fixture",
  taskId: TASK_ID,
  organizationId: "org_fixture",
  automationId: null,
  automationOrigin: null,
  automationRunId: null,
  runAutomationId: null,
  startedFrom: null,
  source: null,
  startedByAgentId: null,
  conversationId: "00000000-0000-4000-8000-0000000000cc",
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  contextWindow: "standard",
  descriptionSnapshot: "# Landing page\n",
  prompt: null,
  repository: "acme/app",
  branch: null,
  startBranch: "main",
  title: "Landing page",
  archivedAt: null,
  archivedBy: null,
  disabledServers: [],
  author: null,
  githubAccess: "app",
  kind: "coder",
  face: null,
  managerRole: null,
  managerTemplate: null,
  instructions: null,
  createdAt: new Date("2026-11-01T00:00:00Z"),
  machine: "vercel",
  deviceId: null,
  sandboxProvider: null,
  permissionMode: "full_access",
};

const MANAGER = {
  ...BASE,
  kind: "manager",
  taskId: null,
  descriptionSnapshot: null,
  title: "Design",
  startBranch: null,
};

const FIXTURES = {
  coder: { agent: BASE, gates: except("manager", "chief-of-staff", "slack") },
  coderManaged: {
    agent: { ...BASE, startedByAgentId: "00000000-0000-4000-8000-0000000000ee" },
    gates: except("manager", "chief-of-staff", "slack", "unmanaged"),
  },
  manager: { agent: MANAGER, gates: except("task", "coder", "chief-of-staff", "slack") },
  chiefOfStaff: {
    agent: { ...MANAGER, title: "Chief of Staff", managerRole: "chief_of_staff" },
    gates: except("task", "coder", "slack"),
  },
};

const coBy = checkout.COMMIT_BY?.REQUESTER;

const authorship =
  coBy === undefined
    ? undefined
    : {
        by: coBy,
        coAuthors: [
          "Co-authored-by: example-bot[bot] <1+example-bot[bot]@users.noreply.github.com>",
        ],
      };

function standingOf(agent, open) {
  return { agent: Option ? Option.some(agent) : agent, open: new Set(open), experiments };
}

function promptOf(agent, open) {
  return instructions.agentCoderInstructions(agent, {
    authorship,
    workspace: "acme",
    developerName: "Ada Example",
    taskNumber: 42,
    standing: standingOf(agent, open),
    harness: protocol.RUNNER_HARNESS?.CLAUDE_CODE,
    repositories: REPOSITORIES,
    unconnected: [],
    rules: [],
    wakesOff: [],
    workingStyle: undefined,
  });
}

const prompts = {};
const tools = {};
const withTask = [];

for (const [key, { agent, gates: open }] of Object.entries(FIXTURES)) {
  try {
    prompts[key] = promptOf(agent, open);
  } catch (error) {
    if (agent.taskId === null && String(error).includes(NO_TASK_THROW)) {
      try {
        prompts[key] = promptOf({ ...agent, taskId: TASK_ID }, open);
        withTask.push(key);
      } catch (again) {
        prompts[key] = null;
        errors.push(`prompt ${key}: ${String(again).slice(0, 300)}`);
      }
    } else {
      prompts[key] = null;
      errors.push(`prompt ${key}: ${String(error).slice(0, 300)}`);
    }
  }

  try {
    const standing = standingOf(agent, open);
    const offered = catalog.offeredTools ? catalog.offeredTools(standing) : [];

    tools[key] = offered.map((tool) => {
      const shown = catalog.listedTool ? catalog.listedTool(tool, standing) : tool;

      const loaded = catalog.loadsFirst
        ? catalog.loadsFirst(tool, standing)
        : tool.alwaysLoad === true;

      return {
        name: tool.name,
        description: shown.description,
        input_schema: shown.inputSchema,
        loaded,
      };
    });
  } catch (error) {
    tools[key] = null;
    errors.push(`tools ${key}: ${String(error).slice(0, 300)}`);
  }
}

writeFileSync(
  process.env.PROMPT_SIZE_OUT,
  JSON.stringify({ gates: allGates, prompts, tools, withTask, errors }),
);

process.exit(0);
