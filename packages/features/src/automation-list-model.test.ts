import assert from "node:assert/strict";
import { test } from "vitest";
import { AGENT_FAILURE, AGENT_STATUS } from "./agent-wire.js";
import {
  AUTOMATION_NEXT,
  AUTOMATION_RUN_STANDING,
  AUTOMATIONS_ORDER,
  automationFoldsWith,
  automationGroups,
  automationManager,
  automationNext,
  automationNextRuns,
  automationRanLine,
  automationRunLine,
  automationRunPlace,
  automationRunStanding,
  automationRunTitle,
  automationTriggerText,
  finishedAutomations,
  latestAutomation,
  parseAutomationClock,
} from "./automation-list-model.js";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_LIST_GROUP,
  AUTOMATION_RUN_REASON,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_SCOPE,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
  type AutomationRunSummary,
  type AutomationSummary,
  type AutomationTrigger,
  GITHUB_SENDER,
  GITHUB_TRIGGER_EVENT,
  PULL_REQUEST_MOMENT,
} from "./automation-wire.js";
import { SENTRY_LEVEL, SENTRY_TRIGGER_EVENT, TRIGGER_PROVIDER } from "./trigger-catalog.js";

/**
 * The Automations list as a window draws it: the workspace's automations
 * before the account's personal ones, a schedule said in words, a newest
 * run's standing, and when each runs next. Synthetic ids and words.
 */

const SCHEDULE = {
  kind: AUTOMATION_TRIGGER.SCHEDULE,
  cron: "0 9 * * 1-5",
  timezone: "America/New_York",
} as const;

function automation(id: string, extra: Partial<AutomationSummary> = {}): AutomationSummary {
  return {
    id,
    taskId: null,
    taskName: null,
    workspaceId: "workspace-1",
    name: `Automation ${id}`,
    enabled: true,
    pausedReason: null,
    trigger: SCHEDULE,
    action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Triage today's issues." },
    guards: AUTOMATION_DEFAULT_GUARDS,
    nextRunAt: 5_000,
    lastRun: null,
    createdAt: 1,
    ...extra,
  };
}

function run(extra: Partial<AutomationRunSummary>): AutomationRunSummary {
  return {
    id: "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
    firing: { kind: "manual" },
    status: AUTOMATION_RUN_STATUS.STARTED,
    reason: null,
    agent: null,
    firedAt: 2,
    settledAt: 3,
    ...extra,
  };
}

test("the workspace's automations come before the personal ones, and an owner with none stands nowhere", () => {
  const mine = automation("a", { scope: AUTOMATION_SCOPE.PERSONAL });
  const shared = automation("b", { scope: AUTOMATION_SCOPE.WORKSPACE });
  const older = automation("c");
  const alsoShared = automation("d", { scope: AUTOMATION_SCOPE.WORKSPACE });

  assert.deepEqual(automationGroups([mine, shared, older, alsoShared]), [
    { owner: AUTOMATION_SCOPE.WORKSPACE, automations: [shared, alsoShared] },
    { owner: AUTOMATION_SCOPE.PERSONAL, automations: [mine, older] },
  ]);
  assert.deepEqual(automationGroups([mine]), [
    { owner: AUTOMATION_SCOPE.PERSONAL, automations: [mine] },
  ]);
  assert.deepEqual(automationGroups([]), []);
});

test.each([
  [AUTOMATIONS_ORDER.CREATED, ["d", "b", "c", "a"]],
  [AUTOMATIONS_ORDER.UPDATED, ["a", "d", "b", "c"]],
  [AUTOMATIONS_ORDER.NAME, ["a", "b", "d", "c"]],
  [AUTOMATIONS_ORDER.LAST_RUN, ["c", "d", "a", "b"]],
  [AUTOMATIONS_ORDER.NEXT_RUN, ["d", "c", "a", "b"]],
])(
  "an owner's automations stand in the %s order, one with no run last, one with no change as made, and a tie to the newest made",
  (order, ids) => {
    const listed = [
      automation("a", {
        name: "Audit",
        createdAt: 10,
        updatedAt: 90,
        nextRunAt: 500,
        lastRun: run({ firedAt: 50 }),
      }),
      automation("b", { name: "check deploys", createdAt: 30, enabled: false, nextRunAt: null }),
      automation("c", {
        name: "Weekly digest",
        createdAt: 20,
        updatedAt: 20,
        nextRunAt: 200,
        lastRun: run({ firedAt: 80 }),
      }),
      automation("d", {
        name: "Nightly sweep",
        createdAt: 40,
        updatedAt: 40,
        nextRunAt: 200,
        lastRun: run({ firedAt: 50 }),
      }),
    ];

    assert.deepEqual(
      automationGroups(listed, order).flatMap((group) => group.automations.map(({ id }) => id)),
      ids,
    );
  },
);

test("a one-time automation that ran and stands paused is finished, in no owner's group, and one its run set going again is not", () => {
  const once = {
    kind: AUTOMATION_TRIGGER.SCHEDULE,
    at: "2026-11-19T17:30",
    timezone: "America/Los_Angeles",
  } as const;

  // Nov 19, 17:30 in Los Angeles (UTC-8) is Nov 20, 01:30 UTC.
  const ranAt = run({ firing: { kind: "schedule", dueAt: Date.UTC(2026, 10, 20, 1, 30) } });
  const ran = automation("a", { trigger: once, enabled: false, nextRunAt: null, lastRun: ranAt });
  const rearmed = automation("b", { trigger: once, lastRun: ranAt });
  const turnedOff = automation("c", { enabled: false });

  assert.deepEqual(automationGroups([ran, rearmed, turnedOff]), [
    { owner: AUTOMATION_SCOPE.PERSONAL, automations: [rearmed, turnedOff] },
  ]);
  assert.deepEqual(finishedAutomations([ran, rearmed, turnedOff]), [ran]);
});

test("Finished lists the one-time automations that ran by when each ran, the latest first, whatever the order asked", () => {
  const ranOn = (id: string, at: string, day: number) =>
    automation(id, {
      name: id,
      trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, at, timezone: "UTC" },
      enabled: false,
      nextRunAt: null,
      lastRun: run({
        firing: { kind: "schedule", dueAt: Date.UTC(2026, 10, day, 9) },
        firedAt: Date.UTC(2026, 10, day, 9),
      }),
    });

  const early = ranOn("early", "2026-11-02T09:00", 2);
  const late = ranOn("late", "2026-11-20T09:00", 20);
  const middle = ranOn("middle", "2026-11-10T09:00", 10);

  assert.deepEqual(
    finishedAutomations([early, late, middle]).map(({ id }) => id),
    ["late", "middle", "early"],
  );
});

test("a page with none picked opens on the automation changed latest, a finished one only where none stands", () => {
  const once = {
    kind: AUTOMATION_TRIGGER.SCHEDULE,
    at: "2026-11-19T17:30",
    timezone: "UTC",
  } as const;

  const finished = automation("finished", {
    trigger: once,
    enabled: false,
    nextRunAt: null,
    createdAt: 90,
    lastRun: run({ firing: { kind: "schedule", dueAt: Date.UTC(2026, 10, 19, 17, 30) } }),
  });

  const madeLater = automation("made-later", { createdAt: 50 });
  const changedLater = automation("changed-later", { createdAt: 10, updatedAt: 70 });

  assert.equal(latestAutomation([madeLater, finished, changedLater])?.id, "changed-later");
  assert.equal(latestAutomation([finished])?.id, "finished");
  assert.equal(latestAutomation([]), undefined);
});

test.each([
  {
    agent: { id: "agent-1", title: "Smoke-test the release", status: AGENT_STATUS.COMPLETED },
    said: "Started “Smoke-test the release”",
  },
  { agent: { id: "agent-1", title: null, status: AGENT_STATUS.RUNNING }, said: "Started an agent" },
  {
    agent: null,
    status: AUTOMATION_RUN_STATUS.SKIPPED,
    reason: AUTOMATION_RUN_REASON.CONCURRENCY,
    said: "Skipped: an earlier run's agent was still at work.",
  },
] as const)(
  "a finished one-time automation says what its run started, or why it started nothing: $said",
  ({ said, ...made }) => {
    assert.equal(automationRanLine(run(made)), said);
  },
);

test("a fold asked for stands as asked over any folds, every other group kept", () => {
  const read = [AUTOMATION_LIST_GROUP.PERSONAL] as const;

  assert.deepEqual(automationFoldsWith(read, AUTOMATION_LIST_GROUP.PERSONAL, true), ["personal"]);
  assert.deepEqual(automationFoldsWith(read, AUTOMATION_LIST_GROUP.FINISHED, false), ["personal"]);
  assert.deepEqual(automationFoldsWith(read, AUTOMATION_LIST_GROUP.PERSONAL, false), []);
});

test.each([
  { target: undefined, named: undefined },
  { target: { kind: AUTOMATION_TARGET.NEW_AGENT }, named: undefined },
  { target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: null }, named: undefined },
  { target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: "agent-coder" }, named: undefined },
  { target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: "agent-release" }, named: "Release" },
] as const)(
  "a row names the Manager its runs land on only where the workspace lists it: $target",
  ({ target, named }) => {
    const managers = [
      { id: "agent-release", name: "Release" },
      { id: "agent-triage", name: "Triage" },
    ];

    const listed = automation("a", target === undefined ? {} : { target });

    assert.equal(automationManager(listed, managers)?.name, named);
  },
);

test("a schedule the picker writes is said in words, naming its zone only where it is not the reader's, and any other as its cron", () => {
  const said = (cron: string, timezone = "America/New_York", reader = "Europe/Paris") =>
    automationTriggerText({ kind: AUTOMATION_TRIGGER.SCHEDULE, cron, timezone }, [], reader);

  assert.equal(said("0 9 * * 1-5"), "Weekdays at 9:00 AM Eastern Time");
  assert.equal(said("30 7 * * *", "Europe/London"), "Every day at 7:30 AM United Kingdom Time");
  assert.equal(said("0 9 * * 1"), "Mondays at 9:00 AM Eastern Time");
  assert.equal(said("0 9 * * 0"), "Sundays at 9:00 AM Eastern Time");
  assert.equal(said("0 * * * *", "UTC"), "Every hour");
  assert.equal(said("0 9 * * 1-5", "UTC"), "Weekdays at 9:00 AM UTC");
  assert.equal(said("5 14 * * *"), "Every day at 2:05 PM Eastern Time");
  assert.equal(said("0 9 1 * *"), "0 9 1 * *, Eastern Time");
  assert.equal(said("*/30 9-17 * * 1-5"), "*/30 9-17 * * 1-5, Eastern Time");
  assert.equal(said("0 9 * * 1-5", "America/New_York", "America/New_York"), "Weekdays at 9:00 AM");
  assert.equal(said("0 9 * * 1-5", "Europe/Lisbon"), "Weekdays at 9:00 AM Western European Time");
});

test("a GitHub event is said as what happens, by whom, where, and the labels, branches, drafts, and forks it keeps to, and a webhook as its call", () => {
  const event = (settings: Partial<Extract<AutomationTrigger, { kind: "github" }>> = {}) => ({
    kind: AUTOMATION_TRIGGER.GITHUB,
    event: GITHUB_TRIGGER_EVENT.PULL_REQUEST_UPDATED,
    ...settings,
  });

  assert.equal(
    automationTriggerText(event(), ["acme/ledger"]),
    "When a pull request by people is opened, marked ready, or pushed to in acme/ledger",
  );
  assert.equal(
    automationTriggerText(event({ senders: [GITHUB_SENDER.PEOPLE, GITHUB_SENDER.APP_AGENTS] }), [
      "acme/ledger",
    ]),
    "When a pull request by people or Vespin's agents is opened, marked ready, or pushed to in acme/ledger",
  );
  assert.equal(
    automationTriggerText(
      event({
        senders: [GITHUB_SENDER.PEOPLE, GITHUB_SENDER.PEOPLE, GITHUB_SENDER.OTHER_BOTS],
        moments: [
          PULL_REQUEST_MOMENT.PUSHED,
          PULL_REQUEST_MOMENT.OPENED,
          PULL_REQUEST_MOMENT.PUSHED,
        ],
      }),
      ["acme/ledger"],
    ),
    "When a pull request by people or other bots is opened or pushed to in acme/ledger",
  );
  assert.equal(
    automationTriggerText(
      event({
        senders: Object.values(GITHUB_SENDER),
        moments: [PULL_REQUEST_MOMENT.OPENED, PULL_REQUEST_MOMENT.READY],
        labels: ["bug", "p1"],
        branches: ["main"],
        drafts: true,
        forks: true,
      }),
      ["acme/api", "acme/web", "acme/ledger"],
    ),
    "When a pull request by anyone is opened or marked ready in acme/api, acme/web, or acme/ledger labeled bug or p1 on main, drafts and forks included",
  );
  assert.equal(
    automationTriggerText(
      { kind: AUTOMATION_TRIGGER.GITHUB, event: GITHUB_TRIGGER_EVENT.CHECK_FAILED },
      ["acme/ledger"],
    ),
    "When a check fails in acme/ledger",
  );
  assert.equal(
    automationTriggerText(
      {
        kind: AUTOMATION_TRIGGER.GITHUB,
        event: GITHUB_TRIGGER_EVENT.CHECK_FAILED,
        defaultBranch: true,
        branches: ["release"],
      },
      ["acme/ledger"],
    ),
    "When a check fails in acme/ledger on the default branch or release",
  );
  assert.equal(
    automationTriggerText({ kind: AUTOMATION_TRIGGER.WEBHOOK }, ["acme/ledger"]),
    "When its webhook is called",
  );
});

test("a newest run is working while its agent works, failed where it could not start or its agent failed, and at rest otherwise", () => {
  const agent = (status: (typeof AGENT_STATUS)[keyof typeof AGENT_STATUS]) => ({
    id: "4d5e6f70-8192-4a3b-9c4d-5e6f708192a3",
    title: null,
    status,
  });

  assert.equal(automationRunStanding(null), AUTOMATION_RUN_STANDING.REST);
  assert.equal(
    automationRunStanding(run({ agent: agent(AGENT_STATUS.RUNNING) })),
    AUTOMATION_RUN_STANDING.WORKING,
  );
  assert.equal(
    automationRunStanding(run({ agent: agent(AGENT_STATUS.STARTING) })),
    AUTOMATION_RUN_STANDING.WORKING,
  );
  assert.equal(
    automationRunStanding(run({ status: AUTOMATION_RUN_STATUS.FAILED })),
    AUTOMATION_RUN_STANDING.FAILED,
  );
  assert.equal(
    automationRunStanding(run({ agent: agent(AGENT_STATUS.FAILED) })),
    AUTOMATION_RUN_STANDING.FAILED,
  );
  assert.equal(
    automationRunStanding(run({ agent: agent(AGENT_STATUS.COMPLETED) })),
    AUTOMATION_RUN_STANDING.REST,
  );
  assert.equal(
    automationRunStanding(run({ status: AUTOMATION_RUN_STATUS.SKIPPED })),
    AUTOMATION_RUN_STANDING.REST,
  );
});

test("an automation turned off says so before any instant, and one with no instant due says it has none", () => {
  assert.deepEqual(automationNext(automation("a")), { kind: AUTOMATION_NEXT.AT, at: 5_000 });
  assert.deepEqual(automationNext(automation("a", { enabled: false })), {
    kind: AUTOMATION_NEXT.OFF,
  });
  assert.deepEqual(automationNext(automation("a", { nextRunAt: null })), {
    kind: AUTOMATION_NEXT.UNSCHEDULED,
  });
});

test("an automation fired by an event has no next run to name, a schedule with none is unscheduled", () => {
  const webhook = automation("a", {
    trigger: { kind: AUTOMATION_TRIGGER.WEBHOOK },
    nextRunAt: null,
  });

  assert.deepEqual(automationNext(webhook), { kind: AUTOMATION_NEXT.EVENT });
  assert.deepEqual(automationNext({ ...webhook, enabled: false }), { kind: AUTOMATION_NEXT.OFF });
});

test("a page lists a turned-on schedule's next weekday runs in its zone, and none for one off or fired by an event", () => {
  // Friday Nov 20, 2026, 10:00 in New York, past that day's 9:00 run.
  const now = Date.parse("2026-11-20T15:00:00Z");

  assert.deepEqual(automationNextRuns(automation("a"), now, 3), [
    Date.parse("2026-11-23T14:00:00Z"),
    Date.parse("2026-11-24T14:00:00Z"),
    Date.parse("2026-11-25T14:00:00Z"),
  ]);
  assert.deepEqual(automationNextRuns(automation("a", { enabled: false }), now, 3), []);
  assert.deepEqual(
    automationNextRuns(automation("a", { trigger: { kind: AUTOMATION_TRIGGER.WEBHOOK } }), now, 3),
    [],
  );
});

test("a time of day typed is read as the summary says it and as a 24-hour clock does", () => {
  const read = (text: string) => parseAutomationClock(text);
  assert.deepEqual(read("2:00 AM"), { hour: 2, minute: 0 });
  assert.deepEqual(read("12:30 pm"), { hour: 12, minute: 30 });
  assert.deepEqual(read("12 AM"), { hour: 0, minute: 0 });
  assert.deepEqual(read("9pm"), { hour: 21, minute: 0 });
  assert.deepEqual(read("14:05"), { hour: 14, minute: 5 });
  assert.equal(read("13:00 PM"), undefined);
  assert.equal(read("24:00"), undefined);
  assert.equal(read("2:75"), undefined);
  assert.equal(read("2:"), undefined);
  assert.equal(read("soon"), undefined);
});

test("a run is titled by its agent where the agent has a title, else by what fired it", () => {
  const agent = {
    id: "4d5e6f70-8192-4a3b-9c4d-5e6f708192a3",
    title: "Fix the flaky test",
    status: AGENT_STATUS.RUNNING,
  };

  assert.equal(automationRunTitle(run({ agent })), "Fix the flaky test");
  assert.equal(automationRunTitle(run({ agent: { ...agent, title: null } })), "Run now");
  assert.equal(automationRunTitle(run({ agent: { ...agent, title: "<untitled>" } })), "Run now");
  assert.equal(
    automationRunTitle(run({ firing: { kind: "schedule", dueAt: 1 } })),
    "Scheduled run",
  );

  const sentry = {
    kind: AUTOMATION_TRIGGER.INTEGRATION,
    provider: TRIGGER_PROVIDER.SENTRY,
    event: SENTRY_TRIGGER_EVENT.ISSUE_CREATED,
  } as const;

  assert.equal(
    automationRunTitle(
      run({ agent: null, firing: { ...sentry, subject: { id: "4001", title: "TypeError" } } }),
    ),
    "TypeError",
  );
  assert.equal(
    automationRunTitle(run({ agent: null, firing: { ...sentry, subject: { id: "4001" } } })),
    "Sentry event",
  );

  const github = {
    kind: AUTOMATION_TRIGGER.GITHUB,
    event: GITHUB_TRIGGER_EVENT.PULL_REQUEST_OPENED,
    repository: "acme/app",
    number: 42,
  } as const;

  assert.equal(
    automationRunTitle(run({ agent: null, firing: { ...github, title: "Fix the refresh" } })),
    "Fix the refresh",
  );
  assert.equal(automationRunTitle(run({ agent: null, firing: github })), "GitHub event");
});

test("an agent's run is placed among the runs that started an agent, each agent once, counted from the oldest", () => {
  const started = (id: string, agentId: string) =>
    run({ id, agent: { id: agentId, title: null, status: AGENT_STATUS.COMPLETED } });

  // Newest first, as the runs are read: a skipped run, and an agent handed two runs.
  const runs = [
    started("r5", "agent-c"),
    run({ id: "r4", status: AUTOMATION_RUN_STATUS.SKIPPED }),
    started("r3", "agent-b"),
    started("r2", "agent-a"),
    started("r1", "agent-b"),
  ];

  const middle = automationRunPlace(runs, "agent-b");
  assert.deepEqual(middle && { run: middle.run.id, at: middle.at, count: middle.count }, {
    run: "r3",
    at: 2,
    count: 3,
  });
  assert.equal(middle?.newer, "agent-c");
  assert.equal(middle?.older, "agent-a");
  assert.equal(automationRunPlace(runs, "agent-c")?.newer, undefined);
  assert.equal(automationRunPlace(runs, "agent-a")?.older, undefined);
  assert.equal(automationRunPlace(runs, "agent-z"), undefined);
});

test("a run's line says why it did not start, else where its agent stands, or that it waits", () => {
  const agent = (status: (typeof AGENT_STATUS)[keyof typeof AGENT_STATUS]) => ({
    id: "4d5e6f70-8192-4a3b-9c4d-5e6f708192a3",
    title: null,
    status,
  });

  assert.equal(
    automationRunLine(
      run({ status: AUTOMATION_RUN_STATUS.FAILED, reason: AUTOMATION_RUN_REASON.CREATOR_LEFT }),
    ),
    "Its creator is no longer in the workspace.",
  );
  assert.equal(
    automationRunLine(
      run({ status: AUTOMATION_RUN_STATUS.SKIPPED, reason: AUTOMATION_RUN_REASON.CONCURRENCY }),
    ),
    "Skipped: an earlier run's agent was still at work.",
  );
  assert.equal(
    automationRunLine(run({ status: AUTOMATION_RUN_STATUS.QUEUED })),
    "Waiting to start",
  );
  assert.equal(automationRunLine(run({ status: AUTOMATION_RUN_STATUS.FAILED })), "Couldn't start");
  assert.equal(automationRunLine(run({ agent: agent(AGENT_STATUS.STARTING) })), "Starting…");
  assert.equal(
    automationRunLine(
      run({ status: AUTOMATION_RUN_STATUS.FAILED, reason: AUTOMATION_RUN_REASON.GITHUB_SIGN_IN }),
    ),
    "Its GitHub sign-in expired.",
  );
  assert.equal(automationRunLine(run({ agent: agent(AGENT_STATUS.RUNNING) })), "Working");
  assert.equal(automationRunLine(run({ agent: agent(AGENT_STATUS.COMPLETED) })), "Finished");
  // A run that started a fresh agent in place of a gone one still says where that agent stands.
  assert.equal(
    automationRunLine(
      run({
        agent: agent(AGENT_STATUS.RUNNING),
        reason: AUTOMATION_RUN_REASON.AGENT_REPLACED,
      }),
    ),
    "Working. Started a fresh agent: the one its runs went to was gone or archived.",
  );
  assert.equal(automationRunLine(run({ agent: null })), "Its agent is gone");
  assert.equal(automationRunLine(run({ agent: agent(AGENT_STATUS.FAILED) })), "Failed");
  assert.equal(
    automationRunLine(
      run({
        agent: {
          ...agent(AGENT_STATUS.FAILED),
          failureReason: AGENT_FAILURE.SANDBOX,
        },
      }),
    ),
    "Failed: the sandbox or checkout failed",
  );

  const keyRefused = run({
    agent: {
      ...agent(AGENT_STATUS.FAILED),
      failureReason: AGENT_FAILURE.PROVIDER_KEY,
    },
  });

  assert.equal(
    automationRunLine(keyRefused, "its creator"),
    "Failed: its creator's API key was refused or cannot be read",
    "another's automation names whose key, and no Settings the reader cannot mend",
  );
  assert.equal(
    automationRunLine(keyRefused),
    "Failed: your API key was refused or cannot be read",
    "the reader's own key names no path to a Settings page",
  );

  const onTeammatesAgent = run({
    agent: {
      ...agent(AGENT_STATUS.FAILED),
      failureReason: AGENT_FAILURE.PROVIDER_KEY,
      ownKey: false,
    },
  });

  assert.equal(
    automationRunLine(onTeammatesAgent),
    "Failed: its owner's API key was refused or cannot be read",
    "a same-agent run on a teammate's agent names that agent's owner, whoever made the automation",
  );
  assert.equal(
    automationRunLine(
      run({
        agent: {
          ...agent(AGENT_STATUS.FAILED),
          failureReason: AGENT_FAILURE.PROVIDER_KEY,
          ownKey: true,
        },
      }),
      "its creator",
    ),
    "Failed: your API key was refused or cannot be read",
    "the reader's own agent is the reader's key, even on another's automation",
  );
});

/** A Sentry trigger on the event given, keeping to the filters given. */
function sentry(
  event: (typeof SENTRY_TRIGGER_EVENT)[keyof typeof SENTRY_TRIGGER_EVENT],
  filters?: Extract<AutomationTrigger, { provider: "sentry" }>["filters"],
): AutomationTrigger {
  return {
    kind: AUTOMATION_TRIGGER.INTEGRATION,
    provider: TRIGGER_PROVIDER.SENTRY,
    event,
    ...(filters === undefined ? undefined : { filters }),
  };
}

test("a Sentry trigger is said as its event in Sentry, then the projects, environments, and levels it keeps to, levels least severe first", () => {
  assert.equal(
    automationTriggerText(sentry(SENTRY_TRIGGER_EVENT.ALERT_TRIGGERED)),
    "When an alert fires in Sentry",
  );
  assert.equal(
    automationTriggerText(
      sentry(SENTRY_TRIGGER_EVENT.ISSUE_CREATED, {
        project: ["web", "api"],
        environment: ["production"],
        level: [SENTRY_LEVEL.FATAL, SENTRY_LEVEL.ERROR],
      }),
    ),
    "When a new issue is created in Sentry, for web or api, in production, at error or fatal level",
  );
  assert.equal(
    automationTriggerText(
      sentry(SENTRY_TRIGGER_EVENT.ALERT_TRIGGERED, { level: [SENTRY_LEVEL.WARNING] }),
    ),
    "When an alert fires in Sentry, at warning level",
  );
});

test("an integration's skipped run is titled by its subject, and a same-subject skip says it ran for this issue already", () => {
  const firing = {
    kind: "integration",
    provider: TRIGGER_PROVIDER.SENTRY,
    event: SENTRY_TRIGGER_EVENT.ALERT_TRIGGERED,
    subject: {
      id: "4711",
      title: "TypeError: cart is undefined",
      url: "https://acme.sentry.io/issues/4711/",
    },
  } as const;

  const skipped = run({
    firing,
    status: AUTOMATION_RUN_STATUS.SKIPPED,
    reason: AUTOMATION_RUN_REASON.SAME_SUBJECT,
  });

  assert.equal(automationRunTitle(skipped), "TypeError: cart is undefined");
  assert.equal(
    automationRunLine(skipped),
    "Skipped: already ran for this issue within its cooldown.",
  );
});
