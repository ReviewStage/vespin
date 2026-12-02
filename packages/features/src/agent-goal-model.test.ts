import { MESSAGE_CHANNEL, MESSAGE_ROLE } from "@repo/wire";
import {
  GOAL_EVENT,
  GOAL_PART,
  type GoalNotice,
  SESSION_CLEARED_PART,
} from "@repo/wire/ui-messages";
import { describe, expect, it } from "vitest";
import {
  AGENT_GOAL_STATE,
  GOAL_ASK_WAIT_MS,
  GOAL_NOTICE_LOOK,
  goalAsShown,
  goalConditions,
  goalControlLines,
  goalNoticeShown,
  goalRuns,
  goalVerdict,
  readGoal,
} from "./agent-goal-model.js";
import { AGENT_RUNTIME, AGENT_SENDER, type AgentTranscriptMessage } from "./agent-wire.js";
import { GOAL_REACH, type GoalReach } from "./harness-spec.js";

const CONDITION = "every billing test passes";

function notice(event: GoalNotice["event"], said: Partial<GoalNotice> = {}): GoalNotice {
  return {
    event,
    condition: CONDITION,
    reason: null,
    turns: null,
    tokens: null,
    tokenBudget: null,
    ...said,
  };
}

function turn(
  id: string,
  notices: readonly GoalNotice[],
  startedAt = 1_000,
): AgentTranscriptMessage {
  return {
    id,
    role: MESSAGE_ROLE.ASSISTANT,
    startedAt,
    parts: notices.map((data, at) => ({ type: GOAL_PART, id: String(at), data })),
  };
}

function line(id: string): AgentTranscriptMessage {
  return { id, role: MESSAGE_ROLE.USER, parts: [{ type: "text", text: "go on" }] };
}

function goalOf(messages: readonly AgentTranscriptMessage[], older = false) {
  return readGoal(messages, older).goal;
}

describe("readGoal", () => {
  it("counts the checker's verdicts as turns and keeps its newest reason, past a project's own Stop hook, which is no goal's verdict to draw", () => {
    const hook = notice(GOAL_EVENT.NOT_MET, { condition: "lint is clean", reason: "Run lint." });

    const messages = [
      turn("t1", [
        notice(GOAL_EVENT.SET),
        notice(GOAL_EVENT.NOT_MET, { reason: "3 tests fail." }),
        hook,
        notice(GOAL_EVENT.NOT_MET, { reason: "1 test fails." }),
      ]),
    ];

    const goal = goalOf(messages);
    expect(goalVerdict(hook, goalConditions(messages))).toBeUndefined();

    expect(goal).toEqual({
      condition: CONDITION,
      state: AGENT_GOAL_STATE.ACTIVE,
      setAt: 1_000,
      turns: 3,
      tokens: null,
      tokenBudget: null,
      reason: "1 test fails.",
    });
  });

  it("reads a verdict whose condition holds the words that part it from its reason as the goal's", () => {
    const condition = "lint says [ok]: nothing to fix";

    const goal = goalOf([
      turn("t1", [
        notice(GOAL_EVENT.SET, { condition }),
        notice(GOAL_EVENT.NOT_MET, {
          condition: "lint says [ok",
          reason: "nothing to fix]: 2 warnings.",
        }),
      ]),
    ]);

    expect(goal).toMatchObject({ condition, turns: 2, reason: "2 warnings." });
  });

  it("takes a goal up from a move its harness said where its setting is on an older page, unread, but never from a verdict alone", () => {
    const met = [turn("t9", [notice(GOAL_EVENT.MET, { reason: "All pass.", turns: 4 })])];
    expect(goalOf(met, true)).toMatchObject({
      condition: CONDITION,
      state: AGENT_GOAL_STATE.MET,
      turns: 4,
    });
    const verdict = [turn("t9", [notice(GOAL_EVENT.NOT_MET, { reason: "Run lint." })])];
    expect(goalOf(verdict, true)).toBeUndefined();
    expect(goalOf(met, false)).toBeUndefined();
  });

  it("stands settled until the developer writes again, and stands nowhere once cleared", () => {
    const met = [
      turn("t1", [
        notice(GOAL_EVENT.SET),
        notice(GOAL_EVENT.MET, { reason: "All pass.", turns: 2 }),
      ]),
    ];

    expect(goalOf(met)).toMatchObject({
      state: AGENT_GOAL_STATE.MET,
      turns: 2,
      reason: "All pass.",
    });
    expect(goalOf([...met, line("l2")])).toBeUndefined();
    expect(
      goalOf([...met, { ...line("p"), parts: [{ type: "text", text: "/goal pause" }] }]),
    ).toMatchObject({ state: AGENT_GOAL_STATE.MET });
    expect(
      goalOf([...met, { ...line("w"), sentBy: { kind: AGENT_SENDER.APP, name: "Vespin" } }]),
    ).toMatchObject({
      state: AGENT_GOAL_STATE.MET,
    });

    const steered = [
      {
        ...turn("t1", [notice(GOAL_EVENT.SET)]),
        parts: [
          { type: "step-start" },
          { type: GOAL_PART, id: "0", data: notice(GOAL_EVENT.SET) },
          { type: "step-start" },
          { type: GOAL_PART, id: "1", data: notice(GOAL_EVENT.MET, { reason: "All pass." }) },
        ],
      },
      { ...line("s"), arrivedIn: { journalId: "t1", afterStep: 1 } },
    ];

    expect(goalOf(steered)).toMatchObject({ state: AGENT_GOAL_STATE.MET });

    const cleared = [
      turn("t1", [notice(GOAL_EVENT.SET)]),
      line("l2"),
      turn("t2", [notice(GOAL_EVENT.CLEARED)]),
    ];

    expect(goalOf(cleared)).toBeUndefined();

    const sessionCleared = [
      turn("t1", [notice(GOAL_EVENT.SET)]),
      { ...turn("c", []), parts: [{ type: SESSION_CLEARED_PART, data: { at: 2_000 } }] },
    ];

    expect(goalOf(sessionCleared)).toBeUndefined();

    const unnamed = [
      turn("t1", [notice(GOAL_EVENT.SET), notice(GOAL_EVENT.CLEARED, { condition: "" })]),
    ];

    expect(goalOf(unnamed)).toBeUndefined();
  });

  it("marks a goal whose harness says no end of it (Claude Code) ended, kept, at the next line that opens a turn, but not at a line steered into its own or a caller's word on a call", () => {
    const set = [{ ...turn("t1", [notice(GOAL_EVENT.SET)]), finishedAt: 2_000 }];
    const steered = { ...line("s"), arrivedIn: { journalId: "t1", afterStep: 0 } };
    const woken = { ...line("w"), sentBy: { kind: AGENT_SENDER.APP, name: "Vespin" } };

    const spoken = {
      ...line("v"),
      metadata: { channel: MESSAGE_CHANNEL.VOICE, voice_session_id: "call" },
    };

    for (const later of [steered, spoken]) {
      expect(readGoal([...set, later], false, GOAL_REACH.SETS).goal?.ended).toBeUndefined();
    }

    expect(readGoal([...set, woken], false, GOAL_REACH.SETS).goal).toMatchObject({
      condition: CONDITION,
      state: AGENT_GOAL_STATE.ACTIVE,
      ended: true,
    });
    expect(readGoal([...set, line("l2")], false, GOAL_REACH.PAUSES).goal?.ended).toBeUndefined();
  });
});

describe("goalAsShown", () => {
  const said = (id: string, text: string, sentAt: number): AgentTranscriptMessage => ({
    id,
    role: MESSAGE_ROLE.USER,
    sentAt,
    parts: [{ type: "text", text }],
  });

  it("moves the goal as a /goal line asks, before the harness answers, and then as the harness says", () => {
    const running = [turn("t1", [notice(GOAL_EVENT.SET)])];
    const paused = [...running, said("u1", "/goal pause", 5_000)];

    expect(goalAsShown(readGoal([]), [`/goal ${CONDITION}`], false, 0)?.state).toBe(
      AGENT_GOAL_STATE.ACTIVE,
    );
    expect(goalAsShown(readGoal(paused), [], false, 6_000)?.state).toBe(AGENT_GOAL_STATE.PAUSED);
    expect(goalAsShown(readGoal(paused), [], true, 5_000 + GOAL_ASK_WAIT_MS)?.state).toBe(
      AGENT_GOAL_STATE.ACTIVE,
    );
    const set = [said("u0", `/goal ${CONDITION}`, 5_000)];
    expect(goalAsShown(readGoal(set), [], true, 5_000 + GOAL_ASK_WAIT_MS)?.state).toBe(
      AGENT_GOAL_STATE.ACTIVE,
    );

    const hooked = [
      ...paused,
      turn("t1b", [
        notice(GOAL_EVENT.NOT_MET, { condition: "lint is clean", reason: "Run lint." }),
      ]),
    ];

    expect(goalAsShown(readGoal(hooked), [], false, 6_000)?.state).toBe(AGENT_GOAL_STATE.PAUSED);
    const answered = [...paused, turn("t2", [notice(GOAL_EVENT.RESUMED)])];
    expect(goalAsShown(readGoal(answered), [], false, 6_000)?.state).toBe(AGENT_GOAL_STATE.ACTIVE);
    expect(goalAsShown(readGoal(running), ["/goal clear"], true, 0)).toBe(undefined);
  });
});

describe("goalNoticeShown", () => {
  it("draws nothing for a setting or a project's own Stop hook, a trail for a move of standing, and a card with its reason and turn for a verdict", () => {
    const conditions = new Set([CONDITION]);

    expect(goalNoticeShown(notice(GOAL_EVENT.SET), conditions)).toBeUndefined();
    expect(
      goalNoticeShown(
        notice(GOAL_EVENT.NOT_MET, { condition: "lint passes", reason: "it fails" }),
        conditions,
      ),
    ).toBeUndefined();
    expect(goalNoticeShown(notice(GOAL_EVENT.PAUSED), conditions)).toEqual({
      look: GOAL_NOTICE_LOOK.TRAIL,
      event: GOAL_EVENT.PAUSED,
      words: "Goal paused. The agent stops after this turn.",
    });
    expect(
      goalNoticeShown(
        notice(GOAL_EVENT.NOT_MET, { reason: "Two tests still fail.", turns: 3 }),
        conditions,
      ),
    ).toEqual({
      look: GOAL_NOTICE_LOOK.CARD,
      event: GOAL_EVENT.NOT_MET,
      words: "Goal not met yet",
      reason: "Two tests still fail.",
      turn: "Turn 3",
    });
  });
});

describe("goalControlLines", () => {
  it("takes the developer's pause, resume, and clear, as the harness takes one, for no message where the harness moved the goal for it, but not a goal set, another sender's line, or a line no move answered", () => {
    const own = (text: string): AgentTranscriptMessage => ({
      id: text,
      role: MESSAGE_ROLE.USER,
      parts: [{ type: "text", text }],
    });

    const MOVES = new Map<string, GoalNotice["event"]>([
      ["/goal pause", GOAL_EVENT.PAUSED],
      ["/goal resume", GOAL_EVENT.RESUMED],
    ]);

    const answered = (line: AgentTranscriptMessage, reach?: GoalReach) =>
      goalControlLines(
        [line, turn(`${line.id} turn`, [notice(MOVES.get(line.id) ?? GOAL_EVENT.CLEARED)])],
        reach,
      ).has(line.id);

    expect(
      ["/goal pause", "/goal resume", "/goal clear"].map((text) => answered(own(text))),
    ).toEqual([true, true, true]);
    expect(
      ["/goal pause", "/goal resume", "/goal clear"].map((text) =>
        answered(own(text), GOAL_REACH.SETS),
      ),
    ).toEqual([false, false, true]);
    const running = readGoal([turn("t1", [notice(GOAL_EVENT.SET)])], false, GOAL_REACH.SETS);
    expect(goalAsShown(running, ["/goal pause"], true, 0, GOAL_REACH.SETS)?.state).toBe(
      AGENT_GOAL_STATE.ACTIVE,
    );
    expect(answered(own(`/goal ${CONDITION}`))).toBe(false);
    expect(
      answered({
        ...own("/goal clear"),
        sentBy: { name: "Nightly", kind: AGENT_SENDER.AUTOMATION },
      }),
    ).toBe(false);
    const pause = { ...own("/goal pause"), arrivedIn: { journalId: "t", afterStep: 1 } };
    const resume = { ...own("/goal resume"), arrivedIn: { journalId: "t", afterStep: 2 } };

    const midTurn = goalControlLines([
      turn("t", [notice(GOAL_EVENT.PAUSED), notice(GOAL_EVENT.RESUMED)]),
      pause,
      resume,
    ]);

    expect([...midTurn]).toEqual([pause.id, resume.id]);

    const teammates = { ...pause, id: "theirs", sentBy: { name: "Grace", userId: "grace" } };
    const starters = { ...pause, id: "own", sentBy: { name: "Ada", userId: "ada" } };

    const shared = goalControlLines(
      [turn("t", [notice(GOAL_EVENT.PAUSED)]), teammates, starters],
      GOAL_REACH.PAUSES,
      "ada",
    );

    expect([...shared]).toEqual(["own"]);

    const theirClear = {
      ...own("/goal clear"),
      id: "their clear",
      sentBy: { name: "Grace", userId: "grace" },
    };

    expect(
      goalControlLines(
        [theirClear, turn("c", [notice(GOAL_EVENT.CLEARED)])],
        GOAL_REACH.SETS,
        "ada",
      ).has("their clear"),
    ).toBe(true);
    const setTurn = turn("s", [notice(GOAL_EVENT.SET)]);
    expect(goalControlLines([own("/goal clear"), setTurn], GOAL_REACH.SETS).size).toBe(0);

    const pictured = {
      ...own("/goal clear"),
      parts: [
        { type: "text", text: "/goal clear" },
        { type: "file", mediaType: "image/png", url: "https://app.test/p.png" },
      ],
    };

    expect(
      goalControlLines([pictured, turn("c", [notice(GOAL_EVENT.CLEARED)])], GOAL_REACH.SETS).size,
    ).toBe(0);
    expect(goalControlLines([own("/goal clear"), turn("words", [])]).size).toBe(0);
  });
});

it("a goal runs while set and active, and no longer once paused, met, or ended by a later turn", () => {
  const set = turn("t1", [notice(GOAL_EVENT.SET)]);

  expect(goalRuns([set], false, AGENT_RUNTIME.CODEX)).toBe(true);
  expect(goalRuns([set, turn("t2", [notice(GOAL_EVENT.PAUSED)])], false, AGENT_RUNTIME.CODEX)).toBe(
    false,
  );
  expect(goalRuns([set, turn("t2", [notice(GOAL_EVENT.MET)])], false, AGENT_RUNTIME.CODEX)).toBe(
    false,
  );
  const settledTurn = { ...set, finishedAt: 2_000 };
  const woken = { ...line("w"), sentBy: { kind: AGENT_SENDER.APP, name: "Vespin" } };

  expect(goalRuns([settledTurn, woken], false, AGENT_RUNTIME.CLAUDE_CODE)).toBe(false);
  expect(goalRuns([], false, AGENT_RUNTIME.CODEX)).toBe(false);
});
