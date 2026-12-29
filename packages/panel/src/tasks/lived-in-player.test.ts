import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { type InboxSpec, LIVED_IN_MANAGER_KEY } from "@repo/demo/stories";
import { AGENT_STATUS, PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { INBOX_ASK, INBOX_MESSAGE_AUTHOR, knownAsk } from "@repo/features/inbox-wire";
import { TASKS_READ } from "@repo/features/tasks-view";
import { type AppStateSnapshot, RUN_PROFILE } from "@repo/host/app-state";
import { initialAppState } from "@repo/host/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  playChat,
  playedAgentInboxes,
  playedAgentPullRequests,
  playedAgents,
  playedChatLines,
  playedItem,
  playInboxAnswer,
} from "./lived-in-player.js";
import {
  BEAT_STEP,
  BEAT_TRIGGER,
  type Beat,
  LIVED_IN_OFF_SCRIPT_CHAT_REPLIES,
  MERGEABLE_ASK_TITLE,
  SCRIPTED_AGENT,
  SHIP_ASK_TITLE,
} from "./lived-in-script.js";
import { LIVED_IN_SCENARIO, type LivedInScenarioName } from "./lived-in-variant.js";
import {
  LIVED_IN_AGENTS,
  LIVED_IN_TASKS,
  livedInAgentInboxes,
  livedInChatAgentId,
  livedInManagerChats,
  livedInTaskInboxes,
} from "./lived-in-world.js";

const CHIEF = livedInChatAgentId(SCRIPTED_AGENT.CHIEF_OF_STAFF) ?? "";

function lastWords(agentId: string): string | undefined {
  return playedChatLines().get(agentId)?.at(-1)?.text;
}

function productStatus() {
  const product = livedInChatAgentId(LIVED_IN_MANAGER_KEY.PRODUCT);

  return playedAgents(LIVED_IN_AGENTS).find((agent) => agent.id === product)?.status;
}

function chiefStatus() {
  return playedAgents(LIVED_IN_AGENTS).find((agent) => agent.id === CHIEF)?.status;
}

describe("the lived-in demo's scripted replies", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("answers the merge question loosely worded, working first, and puts its ask in the Inbox", async () => {
    playChat(CHIEF, "hey, can we merge anything yet?", "sent-merge");
    await vi.advanceTimersByTimeAsync(1000);

    expect(chiefStatus()).toBe(AGENT_STATUS.RUNNING);

    const asked = lastWords(CHIEF);

    while (lastWords(CHIEF) === asked) await vi.advanceTimersByTimeAsync(100);

    expect(lastWords(CHIEF)).toMatch(
      /^18 of your open PRs could merge now.*touched any PRs yet\.$/u,
    );

    await vi.advanceTimersByTimeAsync(30_000);

    expect(chiefStatus()).toBe(AGENT_STATUS.COMPLETED);
    expect(playedAgentInboxes(livedInAgentInboxes())[CHIEF]?.map((item) => item.title)).toContain(
      MERGEABLE_ASK_TITLE,
    );
  });

  it("gives an off-script message a plausible reply in that message's thread", async () => {
    playChat(CHIEF, "What should we name the new office plant?", "sent-plant");
    await vi.advanceTimersByTimeAsync(30_000);

    const lines = playedChatLines().get(CHIEF) ?? [];

    expect(LIVED_IN_OFF_SCRIPT_CHAT_REPLIES).toContain(lastWords(CHIEF));
    expect(lines.at(-1)?.replyTo).toBe(lines.find((line) => line.clientKey === "sent-plant"));
  });

  it("reads a beat's gist from what was written, not from a chip's name", async () => {
    playChat(
      CHIEF,
      "[@Find the merge queue flakes](https://vespin.dev/stage/task/4d1e7a02) Investigate",
      "sent-chip",
    );
    await vi.advanceTimersByTimeAsync(30_000);

    expect(LIVED_IN_OFF_SCRIPT_CHAT_REPLIES).toContain(lastWords(CHIEF));
  });

  it("needs a beat's whole phrase, so a stray word of it gets an off-script reply", async () => {
    playChat(CHIEF, "Why did the merge queue kick out my PR?", "sent-queue");
    await vi.advanceTimersByTimeAsync(30_000);

    expect(LIVED_IN_OFF_SCRIPT_CHAT_REPLIES).toContain(lastWords(CHIEF));
  });

  it("lets a second message wait for the first reply rather than cut it short", async () => {
    playChat(CHIEF, "Anything we can merge right now?", "sent-first");
    await vi.advanceTimersByTimeAsync(1500);
    playChat(CHIEF, "And who is on call tonight?", "sent-second");
    await vi.advanceTimersByTimeAsync(4500);

    expect(chiefStatus()).toBe(AGENT_STATUS.RUNNING);

    await vi.advanceTimersByTimeAsync(30_000);
    const said = (playedChatLines().get(CHIEF) ?? []).slice(-4).map((line) => line.text);

    expect(said[0]).toBe("Anything we can merge right now?");
    expect(said[1]).toBe("And who is on call tonight?");
    expect(said[2]).toMatch(/^18 of your open PRs could merge now.*touched any PRs yet\.$/u);
    expect(LIVED_IN_OFF_SCRIPT_CHAT_REPLIES).toContain(said[3]);
  });

  it("merges nothing when an approval is declined", async () => {
    const item = [...livedInTaskInboxes().values()]
      .flat()
      .find((each) => each.title === "Merge #15189 and free 1.2 TB of snapshots?");

    expect(item).toBeDefined();

    if (item === undefined) return;
    playInboxAnswer(item, ["Hold it"]);
    await vi.advanceTimersByTimeAsync(30_000);

    expect(playedItem(item).thread?.at(-1)?.author).toBe(INBOX_MESSAGE_AUTHOR.AGENT);
    expect(
      playedAgentPullRequests().find((each) => each.agentId === item.agentId)?.pullRequest.state,
    ).toBe(PULL_REQUEST_STATE.OPEN);
  });

  it("has the release agent reply Merged once its approval is answered, and merges its PR", async () => {
    const item = [...livedInTaskInboxes().values()]
      .flat()
      .find((each) => each.title === "Ship v0.64.0 tonight?");

    expect(item).toBeDefined();

    if (item === undefined) return;
    playInboxAnswer(item, ["Ship tonight"]);
    await vi.advanceTimersByTimeAsync(30_000);

    expect(playedItem(item).thread?.at(-1)?.text).toMatch(/^Merged #15196/u);
    expect(
      playedAgentPullRequests().find((each) => each.agentId === item.agentId)?.pullRequest.state,
    ).toBe(PULL_REQUEST_STATE.MERGED);
  });

  it("builds workspace reordering however re-order is spelled: Product starts two agents, nothing merges on its own, and both PRs come back with a recording for Approve", async () => {
    playChat(
      CHIEF,
      "Implement drag to re-order workspaces in the workspace picker on the left",
      "sent-reorder",
    );
    await vi.advanceTimersByTimeAsync(6000);

    const root = playedChatLines()
      .get(CHIEF)
      ?.find((line) => line.clientKey === "sent-reorder");

    const started = playedAgents(LIVED_IN_AGENTS).filter((agent) =>
      ["Keep each account's workspace order", "Drag to reorder workspaces in the rail"].includes(
        agent.title ?? "",
      ),
    );

    expect(started.map((agent) => agent.status)).toEqual([
      AGENT_STATUS.RUNNING,
      AGENT_STATUS.RUNNING,
    ]);
    expect(productStatus()).toBe(AGENT_STATUS.RUNNING);
    expect(lastWords(CHIEF)).toMatch(
      /^On it\. I handed this to \[@Product\]\(https:\/\/vespin\.dev\/stage\/agent\//u,
    );
    expect(playedChatLines().get(CHIEF)?.at(-1)?.replyTo).toBe(root);

    const stateOf = (number: number) =>
      playedAgentPullRequests().find((each) => each.pullRequest.number === number)?.pullRequest
        .state;

    await vi.advanceTimersByTimeAsync(15_000);

    expect([stateOf(15241), stateOf(15242)]).toEqual([undefined, undefined]);

    await vi.advanceTimersByTimeAsync(15_000);

    const lines = playedChatLines().get(CHIEF) ?? [];
    const posted = lines.at(-1);
    const request = lines.find((line) => line.clientKey === "sent-reorder");

    const item = playedAgentInboxes(livedInAgentInboxes())[CHIEF]?.find(
      (each) => each.title === SHIP_ASK_TITLE,
    );

    expect([stateOf(15241), stateOf(15242)]).toEqual([
      PULL_REQUEST_STATE.OPEN,
      PULL_REQUEST_STATE.OPEN,
    ]);
    expect(productStatus()).toBe(AGENT_STATUS.COMPLETED);
    expect(posted?.replyTo?.clientKey).toBe("sent-reorder");
    expect(posted?.text).toContain(
      "[@#15241 Keep each account's workspace order](https://github.com/ReviewStage/vespin/pull/15241)",
    );
    expect(posted?.attachments?.map((file) => file.mediaType)).toEqual(["video/webm"]);
    expect((posted?.at ?? 0) - (request?.at ?? 0)).toBeGreaterThanOrEqual(23 * 60_000);
    expect(Math.max(...lines.map((line) => line.at ?? 0))).toBeLessThanOrEqual(Date.now());
    expect(item?.key).toMatch(/^[0-9a-f]{8}$/u);

    if (item === undefined) return;
    playInboxAnswer(item, ["Approve to merge"]);
    await vi.advanceTimersByTimeAsync(8000);

    expect(stateOf(15242)).toBe(PULL_REQUEST_STATE.OPEN);

    await vi.advanceTimersByTimeAsync(30_000);

    expect([stateOf(15241), stateOf(15242)]).toEqual([
      PULL_REQUEST_STATE.MERGED,
      PULL_REQUEST_STATE.MERGED,
    ]);
    const merged = playedChatLines().get(CHIEF)?.at(-1);

    expect(merged?.replyTo?.clientKey).toBe("sent-reorder");
    expect(merged?.text).toMatch(/^Merged \[@#15241 /u);
    expect(merged?.at ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(Date.now());
  });
});

describe("the lived-in demo's seeded times", () => {
  it("fall within the last two hours and keep the Chief of Staff's threads in order", () => {
    const chief = livedInManagerChats(new Map())[CHIEF]?.messages ?? [];

    const times = [
      ...chief.map((message) => message.createdAt),
      ...LIVED_IN_TASKS.flatMap((task) => [task.createdAt, task.updatedAt]),
      ...LIVED_IN_AGENTS.map((agent) => agent.createdAt),
    ];

    const roots = chief
      .toReversed()
      .filter((message) => message.threadRoot === null)
      .map((message) => message.createdAt);

    expect(Math.min(...times)).toBeGreaterThanOrEqual(Date.now() - 2 * 60 * 60_000);
    expect(Math.max(...times)).toBeLessThanOrEqual(Date.now());
    expect(roots).toEqual(roots.toSorted((a, b) => a - b));
  });
});

const THE_PEOPLE = ["Dean Stratakos", "Charles Pan"];

const OWN_LINKS = [
  "https://github.com/ReviewStage/",
  "https://github.com/apps/vespin/",
  "https://vespin.dev/",
  "https://stage-example.slack.com/",
  "https://avatars.githubusercontent.com/",
  "https://chatgpt.com/connector_platform_oauth_redirect",
  "http://localhost:",
];

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gu;

const RESERVED_DOMAIN = /@(?:[\w-]+\.)*example\.(?:com|org|net)$/u;

const LINK = /https?:\/\/[^\s"'`)\]]+/gu;

const MENTION = /(?<![\w/])@([\p{L}][\w-]*)(?![\w/-])/gu;

const ROW_ID =
  /^(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|(?:user|workspace|fixture)-[\w-]+)$/u;

const PERSON_REF = /"userId":"[^"]*","name":"([^"]*)"/gu;

const PERSON_AUTHOR = /"authorKind":"person","authorUserId":"[^"]*","authorName":"([^"]*)"/gu;

function shownText(shown: readonly object[], listed: ReadonlySet<string>): string {
  return JSON.stringify(shown, (key, value) =>
    ROW_ID.test(key) && !listed.has(key) ? undefined : value,
  );
}

function matchedIn(text: string, pattern: RegExp): readonly string[] {
  return [...text.matchAll(pattern)].map((match) => match[1] ?? match[0]);
}

interface Scenario {
  readonly script: typeof import("./lived-in-script.js");
  readonly world: typeof import("./lived-in-world.js");
  readonly pictures: typeof import("@repo/demo/pictures");
  readonly loader: typeof import("./tasks-fixture-loader.js");
}

async function loadScenario(search: string): Promise<Scenario> {
  vi.resetModules();
  vi.stubGlobal("location", { search });

  return {
    script: await import("./lived-in-script.js"),
    world: await import("./lived-in-world.js"),
    pictures: await import("@repo/demo/pictures"),
    loader: await import("./tasks-fixture-loader.js"),
  };
}

function livedInSnapshot(): AppStateSnapshot {
  const base = initialAppState(
    {
      launch: { profile: RUN_PROFILE.LIVED_IN, captureMode: false, fixtureMode: true },
      runMode: { requiresAccount: false, sendsNetwork: false },
      appVersion: "0.0.0",
      packaged: false,
      platform: "web",
    },
    false,
    [],
  );

  return { ...base, version: 1, window: { fullScreen: false } };
}

function askedIn(beats: readonly Beat[]): readonly InboxSpec[] {
  return beats.flatMap((beat) =>
    beat.plays.flatMap((step) => {
      if (step.kind === BEAT_STEP.ASK) return [step.ask];

      return step.kind === BEAT_STEP.SAY && step.ask !== undefined ? [step.ask] : [];
    }),
  );
}

describe.each(Object.values(LIVED_IN_SCENARIO))("the lived-in %s scenario", (name) => {
  let scenario: Scenario;

  beforeAll(async () => {
    scenario = await loadScenario(`?fixture=${RUN_PROFILE.LIVED_IN}&scenario=${name}`);
  });

  afterAll(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("is the one a page asking for it plays", () => {
    expect(scenario.script.LIVED_IN_PLAYING).toBe(scenario.script.LIVED_IN_SCENARIOS[name]);
  });

  it("loads through the fixture loader, as a page in fixture mode does", async () => {
    await scenario.loader.loadTasksFixture();
    const fixture = scenario.loader.loadedTasksFixture();

    expect(fixture).toBeDefined();

    const view = fixture?.fixtureTasksView({ fixtureMode: true, profile: RUN_PROFILE.LIVED_IN });

    expect(view?.listStatus).toBe(TASKS_READ.READY);
    expect(view?.tasks?.length).toBeGreaterThan(0);
    expect(fixture?.fixtureAppState(livedInSnapshot()).account).toMatchObject({
      name: "Dean Stratakos",
    });
  });

  it("names only Managers in its cast, and finishes or merges only stories it started", () => {
    const { beats } = scenario.script.LIVED_IN_SCENARIOS[name];
    const started = new Set<number>();
    const missing: string[] = [];

    for (const beat of beats) {
      if (
        beat.when.kind !== BEAT_TRIGGER.INBOX_ANSWER &&
        scenario.world.livedInChatAgentId(beat.when.agent) === undefined
      ) {
        missing.push(`${beat.name}: no Manager ${beat.when.agent}`);
      }

      for (const step of beat.plays) {
        if (step.kind === BEAT_STEP.START) {
          started.add(step.story.n);

          if (scenario.world.livedInChatAgentId(step.manager) === undefined) {
            missing.push(`${beat.name}: no Manager ${step.manager}`);
          }
        }

        const stories =
          step.kind === BEAT_STEP.FINISH
            ? [step.story]
            : step.kind === BEAT_STEP.MERGE
              ? (step.stories ?? [])
              : [];

        for (const story of stories.filter((each) => !started.has(each))) {
          missing.push(`${beat.name}: story ${story} was never started`);
        }
      }
    }

    expect(missing).toEqual([]);
  });

  it("answers only Inbox cards that exist, by options they offer", () => {
    const { beats } = scenario.script.LIVED_IN_SCENARIOS[name];

    const offered = new Map<string, Set<string>>();

    const offer = (title: string, options: readonly string[]) => {
      const held = offered.get(title) ?? new Set<string>();

      for (const option of options) held.add(option);
      offered.set(title, held);
    };

    for (const item of [
      ...[...scenario.world.livedInTaskInboxes().values()].flat(),
      ...Object.values(scenario.world.livedInAgentInboxes()).flat(),
    ]) {
      offer(
        item.title,
        (item.thread ?? []).flatMap((message) => {
          const ask = message.ask === undefined ? undefined : knownAsk(message.ask);

          return ask?.type === INBOX_ASK.DECIDE ? ask.options.map((option) => option.label) : [];
        }),
      );
    }

    for (const ask of askedIn(beats)) {
      offer(
        ask.title,
        ask.thread.flatMap((line) => line.options ?? []),
      );
    }

    const missing = beats.flatMap(({ name: beat, when }) => {
      if (when.kind !== BEAT_TRIGGER.INBOX_ANSWER) return [];
      const options = offered.get(when.title);

      if (options === undefined) return [`${beat}: no Inbox card "${when.title}"`];

      return options.has(when.chose) ? [] : [`${beat}: "${when.title}" offers no "${when.chose}"`];
    });

    expect(missing).toEqual([]);
  });

  it("recommends only options its asks offer, and attaches only fixture media", () => {
    const { beats } = scenario.script.LIVED_IN_SCENARIOS[name];
    const media = scenario.pictures.LIVED_IN_MEDIA;

    const unrecommendable = askedIn(beats).flatMap(({ title, thread }) =>
      thread.flatMap((line) =>
        line.recommended === undefined || (line.options ?? []).includes(line.recommended)
          ? []
          : [`${title}: ${line.recommended}`],
      ),
    );

    const attached = beats.flatMap((beat) =>
      beat.plays.flatMap((step) =>
        step.kind === BEAT_STEP.SAY
          ? (step.pictures ?? []).flatMap((picture) => [
              picture.id,
              ...(picture.before === undefined ? [] : [picture.before]),
            ])
          : [],
      ),
    );

    const filed = askedIn(beats).flatMap(({ thread }) =>
      thread.flatMap((line) => (line.files ?? []).map((file) => file.id)),
    );

    expect(unrecommendable).toEqual([]);
    expect([...attached, ...filed].filter((id) => !media.has(id))).toEqual([]);
  });

  it("shows no person but Dean and Charles, and no customer's address or link", async () => {
    await scenario.loader.loadTasksFixture();
    const fixture = scenario.loader.loadedTasksFixture();
    const view = fixture?.fixtureTasksView({ fixtureMode: true, profile: RUN_PROFILE.LIVED_IN });
    const state = fixture?.fixtureAppState(livedInSnapshot());
    const { beats } = scenario.script.LIVED_IN_SCENARIOS[name];

    const listed = new Set([
      ...(view?.tasks ?? []).map((task) => task.id),
      ...(view?.taskAgents ?? []).map((agent) => agent.id),
      ...(view?.workspaces ?? []).map((workspace) => workspace.id),
      state?.account.status === ACCOUNT_STATUS.SIGNED_IN ? (state.account.id ?? "") : "",
    ]);

    const text = shownText([view ?? {}, state ?? {}, beats], listed);
    const titles = (view?.taskAgents ?? []).map((agent) => agent.title ?? "");

    const mentionable = new Set(
      [...THE_PEOPLE, ...titles].map((each) => (each.split(" ")[0] ?? "").toLowerCase()),
    );

    const people = new Set([...matchedIn(text, PERSON_REF), ...matchedIn(text, PERSON_AUTHOR)]);

    expect(people).toContain("Dean Stratakos");
    expect([...people].filter((person) => !THE_PEOPLE.includes(person))).toEqual([]);
    expect(matchedIn(text, EMAIL).filter((address) => !RESERVED_DOMAIN.test(address))).toEqual([]);
    expect(
      matchedIn(text, LINK).filter((link) => !OWN_LINKS.some((own) => link.startsWith(own))),
    ).toEqual([]);
    expect(
      matchedIn(text, MENTION).filter((mention) => !mentionable.has(mention.toLowerCase())),
    ).toEqual([]);
  });
});

describe("the lived-in tip clips' Slack tag", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("reaches Infra & costs from Slack when its chat first opens, and is answered in Slack", async () => {
    const { world } = await loadScenario("?fixture=lived-in&scenario=tip-clips");
    const player = await import("./lived-in-player.js");
    const infra = world.livedInChatAgentId(LIVED_IN_MANAGER_KEY.INFRA) ?? "";
    vi.useFakeTimers();

    player.playOpened(infra);
    player.playOpened(infra);
    await vi.advanceTimersByTimeAsync(30_000);

    const messages = world.livedInManagerChats(player.playedChatLines())[infra]?.messages ?? [];

    expect(
      messages.toReversed().map(({ authorName, slackMirrored }) => ({ authorName, slackMirrored })),
    ).toEqual([
      { authorName: "Charles Pan", slackMirrored: true },
      { authorName: "Infra & costs", slackMirrored: true },
    ]);
  });
});

describe("choosing a lived-in scenario", () => {
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it.each([
    ["", LIVED_IN_SCENARIO.LAUNCH_REORDER],
    ["?fixture=lived-in", LIVED_IN_SCENARIO.LAUNCH_REORDER],
    ["?fixture=lived-in&scenario=no-such-scenario", LIVED_IN_SCENARIO.LAUNCH_REORDER],
    ["?fixture=lived-in&scenario=tip-clips", LIVED_IN_SCENARIO.TIP_CLIPS],
  ] satisfies readonly (readonly [string, LivedInScenarioName])[])(
    "plays %j as %s",
    async (search, expected) => {
      const { script } = await loadScenario(search);

      expect(script.LIVED_IN_PLAYING).toBe(script.LIVED_IN_SCENARIOS[expected]);
    },
  );
});
