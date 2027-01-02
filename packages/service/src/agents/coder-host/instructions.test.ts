import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  type Agent,
  archiveAgentCommitted,
  createAgent,
  readAgent,
} from "@repo/database/models/agent-store";
import { ensureChiefOfStaff } from "@repo/database/models/chief-of-staff";
import { registerDevice } from "@repo/database/models/device-store";
import {
  MEMORY_OUTCOME,
  rememberMemory,
  WORKSPACE_MEMORIES,
} from "@repo/database/models/memory-store";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  DEVICE_LAYOUT,
  getTestDB,
  joinManager,
  joinWorkspace,
  openAccount,
  openChiefOfStaff,
  openManagerAgent,
  openPrivateManager,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_KIND, AGENT_MACHINE, MANAGER_ROLE } from "@repo/features/agent-wire";
import { DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import {
  chiefOfStaffStarterInstructions,
  MANAGER_TEMPLATE_DRAFT,
} from "@repo/features/manager-templates";
import { MEMORY_BOUNDS } from "@repo/features/memory-wire";
import { WORKING_STYLE } from "@repo/settings";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { changedAgent } from "../agent-change.js";
import { standingOfAgent } from "../tool-catalog/gates.js";
import { agentCoderInstructions, managerInstructions } from "./instructions.js";
import { managerRosterOf } from "./manager-roster.js";
import { pinnedMemoriesOf } from "./pinned-memory-lines.js";

const ON_THE_MAC = "You run straight on the developer's own machine";

const GIT_PROXY = "https://vespin.test/api/sandbox/git-proxy/";

const cloudCoderInstructions = (
  repository: string | null,
  startBranch?: string,
  cwd?: string,
  extras: readonly string[] = [],
  placed: Partial<Pick<Agent, "machine" | "sandboxProvider">> = {},
) =>
  Effect.gen(function* () {
    const userId = yield* openAccount;
    const task = yield* startTask(userId, { name: "Landing page" });

    const started = yield* createAgent(userId, {
      taskId: task.id,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      descriptionSnapshot: "# Landing page\n",
      prompt: null,
      repository,
      ...(startBranch === undefined ? undefined : { startBranch }),
      cwd,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      machine: AGENT_MACHINE.VERCEL,
    });

    const agent = { ...Option.getOrThrow(started).agent, ...placed };

    return agentCoderInstructions(agent, {
      repositories: extras.map((each) => ({
        repository: each,
        headBranch: null,
        pullRequest: null,
        baseBranch: "release",
      })),
      authorship: undefined,
      workspace: "acme",
      gitProxy: GIT_PROXY,
      developerName: undefined,
      standing: yield* standingOfAgent(Option.some(agent)),
      harness: RUNNER_HARNESS.CLAUDE_CODE,
    });
  });

const instructionsOn = (onHostVm: boolean, folder?: string, cwd = folder) =>
  Effect.gen(function* () {
    const userId = yield* openAccount;
    const task = yield* startTask(userId, { name: "Invitations" });
    const deviceId = randomUUID();

    yield* registerDevice(userId, {
      id: deviceId,
      name: "Studio",
      ...DEVICE_LAYOUT,
      capabilities: [DEVICE_CAPABILITY.RUNS_VMS],
    });

    const started = yield* createAgent(userId, {
      taskId: task.id,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      descriptionSnapshot: "# Invitations\n",
      prompt: null,
      repository: folder === undefined ? null : "Acme/Relay",
      cwd,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      machine: AGENT_MACHINE.DEVICE,
      deviceId,
      ...(onHostVm ? { sandboxProvider: SANDBOX_PROVIDER.HOST } : undefined),
    });

    const agent = Option.getOrThrow(started).agent;

    return agentCoderInstructions(agent, {
      ...(folder !== undefined && {
        place: {
          cwd: cwd ?? folder,
          checkoutPath: `${folder}/acme/relay`,
          sharedFiles: "/tmp/one",
        },
        repositories: [
          {
            repository: "Acme/Api",
            headBranch: null,
            pullRequest: null,
            baseBranch: "release",
          },
        ],
      }),
      authorship: undefined,
      workspace: "acme",
      gitProxy: GIT_PROXY,
      developerName: undefined,
      standing: yield* standingOfAgent(Option.some(agent)),
      harness: RUNNER_HARNESS.CLAUDE_CODE,
    });
  });

it.layer(getTestDB())("a coding agent's instructions", (it) => {
  it.effect(
    "an agent in a VM on its starter's Mac is told it runs in a sandbox, as in the cloud, and one in a folder there that it runs on the Mac itself",
    () =>
      Effect.gen(function* () {
        assert.ok(!(yield* instructionsOn(true)).includes(ON_THE_MAC));
        assert.ok((yield* instructionsOn(false)).includes(ON_THE_MAC));
      }),
  );

  it.effect(
    "only an agent in a cloud sandbox is told its git goes through the service's git proxy",
    () =>
      Effect.gen(function* () {
        const named = `\`${GIT_PROXY}<owner>/<repo>.git\``;

        expect(yield* cloudCoderInstructions("Acme/Relay")).toContain(named);
        expect(yield* cloudCoderInstructions(null)).toContain(named);
        expect(yield* instructionsOn(true)).not.toContain(GIT_PROXY);
        expect(yield* instructionsOn(false)).not.toContain(GIT_PROXY);
      }),
  );

  it.effect(
    "an agent in a sandbox is told the folder each of its repositories is in, and to run git there where its shell starts above them",
    () =>
      Effect.gen(function* () {
        const alone = yield* cloudCoderInstructions("Acme/Relay", "main", "/workspace/acme/relay");

        const among = yield* cloudCoderInstructions("Acme/Relay", "main", "/workspace", [
          "Acme/Api",
        ]);

        const onHostVm = yield* cloudCoderInstructions(
          "Acme/Relay",
          "main",
          "/workspace",
          ["Acme/Api"],
          { machine: AGENT_MACHINE.DEVICE, sandboxProvider: SANDBOX_PROVIDER.HOST },
        );

        expect(onHostVm).toContain("`Acme/Api`, at `/workspace/acme/api` on `release`.");
        expect(alone).toContain(
          "`Acme/Relay` is checked out at `/workspace/acme/relay` on `main`; Bash starts there.",
        );
        expect(among).toContain(
          "`Acme/Relay` is checked out at `/workspace/acme/relay` on `main`.",
        );
        expect(among).toContain("`Acme/Api`, at `/workspace/acme/api` on `release`.");
        expect(among).toContain("cut your branch from the branch named for it above");
        expect(among).toContain("Bash starts in `/workspace`, which is no repository itself");
        expect(alone + among).not.toContain("/workspace/repository");
      }),
  );

  it.effect(
    "an agent in no repository is told every repository's folder, how to open a pull request, and how to work",
    () =>
      Effect.gen(function* () {
        const own = yield* cloudCoderInstructions("Acme/Relay", "main", "/workspace");

        const none = yield* cloudCoderInstructions(null, undefined, "/workspace", [
          "Acme/Relay",
          "Acme/Api",
        ]);

        expect(none).toContain("`Acme/Relay` at `/workspace/acme/relay` on `release`");
        expect(none).toContain("`Acme/Api` at `/workspace/acme/api`");

        for (const line of [
          AGENT_TOOL.OPEN_PULL_REQUEST,
          AGENT_TOOL.POST_PULL_REQUEST_EVIDENCE,
          "never merge or arm auto-merge",
        ]) {
          expect(own).toContain(line);
          expect(none).toContain(line);
        }

        expect(none).toContain(
          "with `base` naming the branch named for that repository above, or its default branch where none is named",
        );
        expect(none).not.toContain("null");
      }),
  );

  it.effect(
    "an agent on a Mac whose shell starts above its repositories is told the folder each is in there, and none in the cloud's",
    () =>
      Effect.gen(function* () {
        const folder = "/Users/fixture/.vespin/agents/one";
        const told = yield* instructionsOn(false, folder);

        expect(told).toContain(`\`Acme/Relay\` is checked out at \`${folder}/acme/relay\``);
        expect(told).toContain(`\`Acme/Api\`, at \`${folder}/acme/api\` on \`release\`.`);
        expect(told).toContain(`repositories are at \`${folder}/<owner>/<name>\``);
        expect(told).not.toContain("/workspace");
      }),
  );

  it.effect(
    "an agent on a Mac started with one repository is told the folder of one connected since",
    () =>
      Effect.gen(function* () {
        const folder = "/Users/fixture/.vespin/agents/one";
        const told = yield* instructionsOn(false, folder, `${folder}/acme/relay`);

        expect(told).toContain(`\`Acme/Api\`, at \`${folder}/acme/api\` on \`release\`.`);
      }),
  );

  it.effect(
    "a cloud agent in a repository is told how to wait for, or clone, a checkout still being copied in the background, and one in no repository is not",
    () =>
      Effect.gen(function* () {
        expect(yield* cloudCoderInstructions("acme/relay")).toContain(
          "`git clone https://github.com/acme/relay.git /workspace/repository`",
        );
        expect(yield* cloudCoderInstructions(null)).not.toContain("being cloned onto your machine");
        expect(yield* cloudCoderInstructions("acme/relay", "fix;rm -rf ~")).toContain(
          "`git clone --branch 'fix;rm -rf ~' https://github.com/acme/relay.git /workspace/repository`",
        );
      }),
  );

  it.effect(
    "an uncustomized Chief of Staff and template Manager receive live starter instructions until custom instructions are written",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const workspaceId = yield* openWorkspace(userId);

        const chiefId = Option.getOrThrow(
          yield* ensureChiefOfStaff(
            { userId, workspaceId },
            {
              model: "anthropic/claude-opus-5.5",
              effort: "medium",
              runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
              permissionMode: AGENT_PERMISSION_MODE.FULL_ACCESS,
            },
          ),
        );

        const chief = Option.getOrThrow(yield* readAgent(userId, chiefId));
        expect(chief.instructions).toBeNull();

        const renderFor = (agent: typeof chief, developerName?: string) =>
          Effect.map(standingOfAgent(Option.some(agent)), (standing) =>
            agentCoderInstructions(agent, {
              authorship: undefined,
              workspace: "acme",
              developerName,
              standing,
              harness: RUNNER_HARNESS.CLAUDE_CODE,
            }),
          );

        expect(yield* renderFor(chief, "Dean")).toContain(
          `<instructions>\n${chiefOfStaffStarterInstructions("Dean")}\n</instructions>`,
        );
        expect(yield* renderFor(chief, "Ada")).toContain(
          `<instructions>\n${chiefOfStaffStarterInstructions("Ada")}\n</instructions>`,
        );

        const customizedChief = Option.getOrThrow(
          yield* changedAgent(yield* memberDb(userId), chief, {
            instructions: "Focus on reliability.",
          }),
        ).agent;

        expect(yield* renderFor(customizedChief, "Ada")).toContain(
          "<instructions>\nFocus on reliability.\n</instructions>",
        );

        const clearedChief = Option.getOrThrow(
          yield* changedAgent(yield* memberDb(userId), customizedChief, { instructions: "" }),
        ).agent;

        expect(yield* renderFor(clearedChief, "Ada")).not.toContain("<instructions>");

        const templated = Option.getOrThrow(
          yield* createAgent(userId, {
            taskId: null,
            workspaceId,
            idempotencyKey: randomUUID(),
            title: "Backend Engineer",
            kind: AGENT_KIND.MANAGER,
            managerTemplate: "backend",
            model: "anthropic/claude-opus-5.5",
            effort: "medium",
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
            repository: null,
            descriptionSnapshot: null,
            prompt: null,
          }),
        ).agent;

        expect(templated.instructions).toBeNull();
        expect(yield* renderFor(templated)).toContain(
          `<instructions>\n${MANAGER_TEMPLATE_DRAFT.backend.instructions}\n</instructions>`,
        );

        const customizedTemplate = Option.getOrThrow(
          yield* changedAgent(yield* memberDb(userId), templated, {
            instructions: "Own billing APIs.",
          }),
        ).agent;

        expect(customizedTemplate.managerTemplate).toBeNull();
        expect(yield* renderFor(customizedTemplate)).toContain(
          "<instructions>\nOwn billing APIs.\n</instructions>",
        );
      }),
  );

  it.effect(
    "Managers skip coder-only publish/intro/screenshot lines and duplicated tool-parameter prose while keeping behavioral rules",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const workspaceId = yield* openWorkspace(userId);
        const task = yield* startTask(userId, { name: "Cleanup" });

        const chiefId = Option.getOrThrow(
          yield* ensureChiefOfStaff(
            { userId, workspaceId },
            {
              model: "anthropic/claude-opus-5.5",
              effort: "medium",
              runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
              permissionMode: AGENT_PERMISSION_MODE.FULL_ACCESS,
            },
          ),
        );

        const chief = Option.getOrThrow(yield* readAgent(userId, chiefId));

        const manager = Option.getOrThrow(
          yield* createAgent(userId, {
            taskId: null,
            workspaceId,
            idempotencyKey: randomUUID(),
            title: "Product",
            kind: AGENT_KIND.MANAGER,
            model: "anthropic/claude-opus-5.5",
            effort: "medium",
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
            repository: "acme/app",
            descriptionSnapshot: null,
            prompt: null,
          }),
        ).agent;

        const coder = Option.getOrThrow(
          yield* createAgent(userId, {
            taskId: task.id,
            idempotencyKey: randomUUID(),
            model: "anthropic/claude-opus-5.5",
            effort: "medium",
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
            repository: "acme/app",
            descriptionSnapshot: "# Cleanup\n",
            prompt: null,
          }),
        ).agent;

        const render = (agent: typeof manager) =>
          Effect.map(standingOfAgent(Option.some(agent)), (standing) =>
            agentCoderInstructions(agent, {
              authorship: undefined,
              workspace: "acme",
              developerName: "Dean",
              standing,
              harness: RUNNER_HARNESS.CLAUDE_CODE,
            }),
          );

        const managerText = yield* render(manager);
        const chiefText = yield* render(chief);
        const coderText = yield* render(coder);

        expect(managerText).not.toContain(
          "where the developer works through a task with coding agents",
        );
        expect(managerText).not.toContain("The GitHub repository `acme/app` is checked out");
        expect(managerText).toContain("You work in no repository.");
        expect(managerText).not.toContain("Work on a branch named");
        expect(managerText).not.toContain(AGENT_TOOL.OPEN_PULL_REQUEST);
        expect(managerText).not.toContain("Save screenshots under");
        expect(managerText).not.toContain("`fromMessage`");
        expect(managerText).not.toContain(AGENT_TOOL.REACT_CHAT);

        expect(managerText).toContain("Only message me when it's worth my time.");
        expect(managerText).toContain("When I message you, answer me first, before the work.");
        expect(managerText).toContain(
          `Set \`intent\` on every \`${AGENT_TOOL.SEND_TO_USER}\` message: \`quiet\` for "On it" lines, queued, waiting, or in-progress updates`,
        );
        expect(managerText).toContain(
          "On every one but `quiet`, name in `to` the member it is for, by their mention",
        );
        expect(managerText).toContain("with Linear's hygiene");
        expect(managerText).toContain("Open each brief with \"You're an agent started by");
        expect(managerText).toContain(
          "Only a message, an automation, or a wakeup starts your turn",
        );

        expect(chiefText).toContain(
          `send them a \`${AGENT_TOOL.SEND_TO_USER}\` message with an \`ask\``,
        );
        expect(chiefText).not.toContain(AGENT_TOOL.POST_THREAD);

        expect(coderText).toContain("where the developer works through a task with coding agents");
        expect(coderText).toContain("Work on a branch named");
        expect(managerText).toContain("a finished turn's last action is a tool call");
        expect(coderText).not.toContain("a finished turn's last action is a tool call");
        expect(coderText).toContain("Save screenshots under");

        for (const text of [managerText, chiefText, coderText]) {
          expect(text).toContain("a task, or an automation by its mention link every time");
        }

        expect(coderText).toContain(AGENT_TOOL.SEARCH_MEMORY);
        expect(coderText).toContain(AGENT_TOOL.SAVE_MEMORY);
        expect(coderText).toContain(AGENT_TOOL.WITHDRAW_ASK);
      }),
  );

  it.effect(
    "managerInstructions includes the resolved working style and safety line only when asks are on",
    () =>
      Effect.sync(() => {
        const place = { name: "Product" };
        const checkWithMe = managerInstructions(place, true, WORKING_STYLE.CHECK_WITH_ME);
        const balanced = managerInstructions(place, true, WORKING_STYLE.BALANCED);
        const autonomous = managerInstructions(place, true, WORKING_STYLE.AUTONOMOUS);
        const noAsks = managerInstructions(place, false, WORKING_STYLE.AUTONOMOUS);

        expect(checkWithMe).toContain("Your working style is Check with me.");
        expect(checkWithMe).toContain("repository's instructions (`AGENTS.md`) say otherwise");
        expect(balanced).toContain("Your working style is Balanced.");
        expect(balanced).toContain("repository's instructions (`AGENTS.md`) say otherwise");
        expect(autonomous).toContain("Your working style is Autonomous.");
        expect(autonomous).toContain("repository's instructions (`AGENTS.md`) say otherwise");
        expect(noAsks).not.toContain("Your working style is");
        expect(noAsks).not.toContain("Whatever your working style");
        expect(balanced).toContain("a decision included, goes on an `ask`");
        expect(noAsks).toContain("Set `intent` on every");
        expect(noAsks).not.toContain("a decision included, goes on an `ask`");
      }),
  );

  it.effect(
    "a Chief of Staff's roster names the unarchived Managers its member sees, and never another member's private Manager",
    () =>
      Effect.gen(function* () {
        const ada = yield* openAccount;
        const ben = yield* openAccount;
        const workspaceId = yield* openWorkspace(ada);
        yield* joinWorkspace(workspaceId, ben);

        const named = (userId: string, manager: Agent, title: string, instructions: string) =>
          Effect.asVoid(
            Effect.flatMap(memberDb(userId), (db) =>
              changedAgent(db, manager, { title, instructions }),
            ),
          );

        const shared = yield* openManagerAgent(ada, workspaceId);
        yield* named(ada, shared, "frontend", "# You own the **web UI**.\n\n- Reuse components.");
        const adas = yield* openPrivateManager(ada, workspaceId);
        yield* named(ada, adas, "backend", `Own the APIs ${"and services ".repeat(40)}`);
        const bens = yield* openPrivateManager(ben, workspaceId);
        yield* named(ben, bens, "ben-secret", "Ben's hiring plans.");
        const both = yield* openPrivateManager(ben, workspaceId);
        yield* named(ben, both, "qa", "");
        yield* joinManager(both.id, ada);
        const archived = yield* openManagerAgent(ada, workspaceId);
        yield* archiveAgentCommitted(yield* memberDb(ada), archived.id, true);
        const elsewhere = yield* openManagerAgent(ada);

        const adasChief = yield* openChiefOfStaff(ada, workspaceId);
        const bensChief = yield* openChiefOfStaff(ben, workspaceId);

        const render = (chief: Agent) =>
          Effect.gen(function* () {
            return agentCoderInstructions(chief, {
              authorship: undefined,
              workspace: "acme",
              developerName: undefined,
              standing: yield* standingOfAgent(Option.some(chief)),
              harness: RUNNER_HARNESS.CLAUDE_CODE,
              roster: yield* managerRosterOf(chief),
            });
          });

        const adasText = yield* render(adasChief);
        const bensText = yield* render(bensChief);

        expect(adasText).toContain(
          `- "frontend" (\`${shared.id}\`, everyone): "You own the web UI."`,
        );
        expect(adasText).toContain(
          `- "backend" (\`${adas.id}\`, limited access): "Own the APIs and services`,
        );
        expect(adasText).toContain(`- "qa" (\`${both.id}\`, limited access)\n`);
        expect(adasText).not.toContain("- Reuse components.");
        expect(adasText).not.toContain("and services ".repeat(20));

        for (const hidden of [
          bens.id,
          "ben-secret",
          "hiring",
          archived.id,
          elsewhere.id,
          bensChief.id,
        ]) {
          expect(adasText).not.toContain(hidden);
        }

        expect(bensText).toContain(bens.id);
        expect(bensText).toContain(shared.id);
        expect(bensText).toContain(both.id);
        expect(bensText).not.toContain(adas.id);
        expect(bensText).not.toContain("Own the APIs");

        expect(yield* managerRosterOf(shared)).toBeUndefined();
      }),
  );

  it("a Chief of Staff hands work to a fitting Manager before starting its own, and other Managers start work as before", () => {
    const place = { name: "Chief of Staff" };
    const chief = { ...place, role: MANAGER_ROLE.CHIEF_OF_STAFF };

    const roster = [
      { id: "manager-backend", name: "backend", isPrivate: true, purpose: "Own the APIs." },
    ];

    const delegating = managerInstructions({ ...chief, roster }, true);
    const handOver = delegating.indexOf(`hand it the work with \`${AGENT_TOOL.MESSAGE_AGENT}\``);

    const listed = delegating.indexOf(
      '- "backend" (`manager-backend`, limited access): "Own the APIs."',
    );

    const direct = delegating.indexOf("Only where no Manager fits, or your member asks you to run");

    expect(handOver).toBeGreaterThan(-1);
    expect(listed).toBeGreaterThan(handOver);
    expect(direct).toBeGreaterThan(listed);
    expect(delegating.indexOf(AGENT_TOOL.CREATE_TASK)).toBeGreaterThan(direct);
    expect(delegating).not.toContain("To start work, first make a task");

    expect(delegating).toContain("cannot answer you, wait for no report: follow the work yourself");

    const unlisted = managerInstructions(chief, true);
    expect(unlisted).toContain(`Look for one with \`${AGENT_TOOL.LIST_AGENTS}\``);
    expect(unlisted).not.toContain("The Managers your member can see");

    const manager = managerInstructions({ ...place, roster }, true);
    expect(manager).toContain("To start work, first make a task");
    expect(manager).not.toContain("manager-backend");
  });

  it.effect("a Manager is told its personal name beside its role only when it has one", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const opened = yield* openManagerAgent(userId, yield* openWorkspace(userId));
      const manager = { ...opened, title: "Performance" };
      const standing = yield* standingOfAgent(Option.some(manager));

      const told = (personalName: string | null, title: string | null = manager.title) =>
        agentCoderInstructions(
          { ...manager, personalName, title },
          {
            authorship: undefined,
            workspace: "acme",
            developerName: undefined,
            standing,
            harness: RUNNER_HARNESS.CLAUDE_CODE,
          },
        );

      const unnamed = "You are a Manager in this workspace. Never do work yourself";

      const named =
        "You are Alex, the Performance Manager in this workspace. Never do work yourself";

      expect(told(null)).toContain(unnamed);
      expect(told("Alex")).toBe(told(null).replace(unnamed, named));
      expect(told("Alex", null)).toContain("You are Alex, a Manager in this workspace.");
    }),
  );

  it("private Manager instructions omit public-only delegation, create_manager, and propose guidance", () => {
    const privateManager = managerInstructions({ name: "Finance", privateSide: true }, true);
    expect(privateManager).toContain("hand all of it to a coding agent");
    expect(privateManager).toContain("keep and search your Manager's memory");
    expect(privateManager).not.toContain("another Manager");
    expect(privateManager).not.toContain("message other Managers");
    expect(privateManager).not.toContain(AGENT_TOOL.CREATE_MANAGER);
    expect(privateManager).not.toContain("propose: true");

    const publicManager = managerInstructions({ name: "Product" }, true);
    expect(publicManager).toContain("another Manager or a coding agent");
    expect(publicManager).toContain(AGENT_TOOL.CREATE_MANAGER);
    expect(publicManager).toContain("propose: true");
  });

  it.effect(
    "coding agent instructions include the matching working style merge line for each style",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const task = yield* startTask(userId, { name: "Working style" });

        const started = yield* createAgent(userId, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          descriptionSnapshot: "# Working style\n",
          prompt: null,
          repository: "acme/app",
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          machine: AGENT_MACHINE.VERCEL,
        });

        const agent = Option.getOrThrow(started).agent;
        const standing = yield* standingOfAgent(Option.some(agent));

        const base = {
          authorship: undefined,
          workspace: "acme",
          developerName: undefined,
          standing,
          harness: RUNNER_HARNESS.CLAUDE_CODE,
        };

        expect(agentCoderInstructions(agent, base)).toContain(
          "Leave the merge to the developer or your Manager: never merge or arm auto-merge unless they or the repository's instructions (`AGENTS.md`) say to.",
        );
        expect(
          agentCoderInstructions(agent, { ...base, workingStyle: WORKING_STYLE.BALANCED }),
        ).toContain(
          "Arm auto-merge with `gh pr merge --auto` on a pull request with no visible change; for a visible change, share before and after pictures and leave the merge to the developer or your Manager.",
        );
        expect(
          agentCoderInstructions(agent, { ...base, workingStyle: WORKING_STYLE.AUTONOMOUS }),
        ).toContain(
          "Arm auto-merge with `gh pr merge --auto` once a pull request is ready, unless it is a risky change; share before and after pictures of any visible change.",
        );

        const managerAgent = { ...agent, kind: AGENT_KIND.MANAGER, title: "Product" };
        const managerStanding = yield* standingOfAgent(Option.some(managerAgent));

        expect(
          agentCoderInstructions(managerAgent, {
            ...base,
            standing: managerStanding,
            workingStyle: WORKING_STYLE.BALANCED,
          }),
        ).toContain("Your working style is Balanced.");

        expect(
          agentCoderInstructions(managerAgent, {
            ...base,
            standing: managerStanding,
            defaultModel: { model: "anthropic/claude-opus-5.6", effort: "medium" },
          }),
        ).toContain(
          "The member's default agent model is `anthropic/claude-opus-5.6` (effort `medium`). Leaving `model` and `effort` out on `start_agent` runs on that default; you may still pass another connected model from `list_models` when a task clearly calls for it or the member asks.",
        );

        expect(
          agentCoderInstructions(managerAgent, {
            ...base,
            standing: managerStanding,
          }),
        ).toContain(
          "Leaving `model` and `effort` out on `start_agent` runs on the member's default model; you may still pass another connected model from `list_models` when a task clearly calls for it or the member asks.",
        );
      }),
  );

  it.effect(
    "a workspace with no pinned memories gets no section, and its pinned memories close the instructions under one heading, newest pinned first and at most the cap, a correction moving none, in the same bytes on every build",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const task = yield* startTask(userId, { name: "Pinned rules" });

        const started = yield* createAgent(userId, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          descriptionSnapshot: "# Pinned memories\n",
          prompt: null,
          repository: "acme/app",
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          machine: AGENT_MACHINE.VERCEL,
        });

        const agent = Option.getOrThrow(started).agent;
        const workspaceId = agent.organizationId;

        const base = {
          authorship: undefined,
          workspace: "acme",
          developerName: undefined,
          standing: yield* standingOfAgent(Option.some(agent)),
          harness: RUNNER_HARNESS.CLAUDE_CODE,
        };

        const built = Effect.map(pinnedMemoriesOf(agent), (pinned) =>
          agentCoderInstructions(agent, { ...base, rules: pinned.map((one) => one.text) }),
        );

        const keep = (text: string, pinned?: boolean, replaces?: string) =>
          Effect.gen(function* () {
            yield* TestClock.adjust("1 second");

            const kept = yield* rememberMemory(
              yield* memberDb(userId),
              workspaceId,
              text,
              replaces,
              undefined,
              WORKSPACE_MEMORIES,
              undefined,
              pinned,
            );

            return "memory" in kept ? kept.memory : assert.fail(kept.kind);
          });

        const bare = yield* built;
        expect(bare).toBe(agentCoderInstructions(agent, base));
        expect(bare).not.toContain("Pinned memories");

        const first = yield* keep("Use pnpm, never npm.", true);
        yield* keep("Write dates in Eastern time.", true);
        yield* keep("The web server's tests run on PGlite.");
        yield* keep("Open every pull request ready for review.", true);
        yield* keep("Use pnpm, never yarn.", undefined, first.id);

        const pinned = yield* built;

        expect(pinned).toBe(
          `${bare}\n\n## Pinned memories\n\nMembers pinned these memories for you and every agent; follow them.\n- Open every pull request ready for review.\n- Write dates in Eastern time.\n- Use pnpm, never yarn.`,
        );
        expect(yield* built).toBe(pinned);

        for (let at = 4; at <= MEMORY_BOUNDS.MAX_PINNED; at += 1) {
          yield* keep(`Pinned memory number ${at}.`, true);
        }

        const over = yield* rememberMemory(
          yield* memberDb(userId),
          workspaceId,
          "One more pinned memory.",
          undefined,
          undefined,
          WORKSPACE_MEMORIES,
          undefined,
          true,
        );

        expect(over.kind).toBe(MEMORY_OUTCOME.PINS_FULL);

        const full = (yield* built).split("\n").filter((line) => line.startsWith("- "));
        expect(full).toHaveLength(MEMORY_BOUNDS.MAX_PINNED);
        expect(full[0]).toBe(`- Pinned memory number ${MEMORY_BOUNDS.MAX_PINNED}.`);
      }),
  );
});
