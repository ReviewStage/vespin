import { AGENT_STATUS, CHECK_SUMMARY, PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { FIRING_MARK } from "@repo/features/automation-firing-mark";
import { DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { type LinkStanding, PULL_REQUEST_MOMENT } from "@repo/features/link-standing-model";
import { MACHINE_CARD_WORDS } from "@repo/features/machine-card-model";
import { MACHINE_COMMAND_MODE } from "@repo/features/machine-command-wire";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { MANAGER_CARD_WORDS } from "@repo/features/manager-overview-model";
import { LINK_CHIP, linkChipOf, mentionWrittenTitle } from "@repo/features/mention-link";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { mentionPill } from "@repo/features/pill-words";
import { TASK_STATUS } from "@repo/features/task-wire";
import { MACHINE_COMMAND_MODE_LABEL } from "@repo/settings";
import { Predicate } from "effect";
import { describe, expect, it } from "vitest";
import { CHIP_MARK, type ChipMarkOf, machineChipMark } from "./chip-mark-model.js";
import { GLYPH } from "./glyph.js";
import { INTEGRATION_MARK_ASSET } from "./integration-marks.js";
import { HARNESS_MARK_ASSET } from "./mark-look.js";
import { nativePillLook, pillGithubPages } from "./pill-look.js";
import {
  agentPreview,
  machinePreview,
  managerPreview,
  type PreviewLook,
  type PreviewNode,
  previewMessages,
  previewTree,
  pullRequestChipPreview,
  type RowPreview,
  suggestionMark,
  syncedPullRequestAt,
  taskPreview,
  threadPreview,
} from "./row-preview-model.js";
import { BRAND_COLOR } from "./tokens/brand-colors.js";
import { RADIUS } from "./tokens/space.js";
import { STATUS_TONE, type StatusTone } from "./tokens/status-tone.js";
import { tileHue } from "./workspace-tile-model.js";

const PAGE = "https://github.com/ada/relay/pull/131";

function writtenOf(label: string): string | undefined {
  const chip = linkChipOf(label, PAGE, null);

  return chip?.kind === LINK_CHIP.MENTION
    ? mentionWrittenTitle(chip.mention, chip.name)
    : undefined;
}

const STANDING: LinkStanding = {
  key: "relay#131",
  title: "Resend an expired invite",
  state: "Open",
  pullRequest: {
    number: 131,
    state: PULL_REQUEST_STATE.OPEN,
    lines: { additions: 20, deletions: 4 },
    files: 3,
    when: { moment: PULL_REQUEST_MOMENT.OPENED, at: 1_000 },
    branches: { base: "main", head: "agent/resend" },
    labels: [],
    comments: undefined,
    commits: undefined,
  },
  issue: undefined,
  opener: { login: "octo-dev", bot: false },
};

const SYNCED = {
  number: 131,
  title: "Let an owner resend an expired invite",
  url: PAGE,
  state: PULL_REQUEST_STATE.OPEN,
  checks: CHECK_SUMMARY.FAILING,
  additions: 21,
  deletions: 4,
  changedFiles: 3,
};

describe("syncedPullRequestAt", () => {
  it("finds the pull request a comment's link is on, whatever the case of its repository", () => {
    const other = { url: "https://github.com/ada/relay/pull/132" };
    const held = { url: "https://github.com/Ada/Relay/pull/131" };
    const rows = [{ url: undefined }, other, held];

    expect(syncedPullRequestAt(rows, `${PAGE}#issuecomment-5`)).toBe(held);
    expect(syncedPullRequestAt(rows, "https://github.com/ada/relay/issues/131")).toBeUndefined();
  });
});

describe("pullRequestChipPreview", () => {
  it("lifts its key and the title its link was written with where the app holds nothing", () => {
    expect(
      pullRequestChipPreview({ page: PAGE, written: writtenOf("relay#131 Resend it") }),
    ).toMatchObject({
      key: "relay#131",
      title: "Resend it",
      standing: undefined,
      checks: undefined,
    });

    expect(pullRequestChipPreview({ page: PAGE, written: writtenOf("relay#131") })).toMatchObject({
      key: "relay#131",
      title: undefined,
    });
  });

  it("says no checks for a pull request no agent of the task opened", () => {
    expect(
      pullRequestChipPreview({ page: PAGE, written: "Resend it", standing: STANDING }),
    ).toMatchObject({
      title: "Resend an expired invite",
      checks: undefined,
      opener: { login: "octo-dev", bot: false },
      openedAt: 1_000,
      branches: { base: "main", head: "agent/resend" },
    });
  });

  it("says the task's agent's own row over GitHub's answer, its checks among it", () => {
    expect(
      pullRequestChipPreview({ page: PAGE, standing: STANDING, synced: SYNCED }),
    ).toMatchObject({
      title: "Let an owner resend an expired invite",
      checks: CHECK_SUMMARY.FAILING,
      lines: { additions: 21, deletions: 4 },
      branches: { base: "main", head: "agent/resend" },
    });
  });
});

const LIGHT_COLORS = {
  ...BRAND_COLOR.LIGHT,
  SELECTED: BRAND_COLOR.LIGHT.CHIP_EDGE,
  GROUPED: BRAND_COLOR.LIGHT.CHIP_HOVER,
  RAISED: BRAND_COLOR.LIGHT.OVERLAY,
  CARD: BRAND_COLOR.LIGHT.CHIP_HOVER,
  ATTENTION_TINT: `${BRAND_COLOR.LIGHT.ATTENTION}24`,
  ACCENT_WASH: `${BRAND_COLOR.LIGHT.ACCENT}1a`,
  ACCENT_EDGE: `${BRAND_COLOR.LIGHT.ACCENT}40`,
};

const TONE_HEX: Readonly<Record<StatusTone, string>> = {
  [STATUS_TONE.NEUTRAL]: LIGHT_COLORS.TEXT_MUTED,
  [STATUS_TONE.WORKING]: LIGHT_COLORS.WORKING,
  [STATUS_TONE.STARTING]: LIGHT_COLORS.STARTING,
  [STATUS_TONE.ATTENTION]: LIGHT_COLORS.ATTENTION,
  [STATUS_TONE.COMPLETE]: LIGHT_COLORS.COMPLETE,
  [STATUS_TONE.MERGED]: LIGHT_COLORS.MERGED,
  [STATUS_TONE.DANGER]: LIGHT_COLORS.DANGER,
};

const toneOf = (tone: StatusTone) => TONE_HEX[tone];

const PREVIEW_LOOK: PreviewLook = {
  colors: LIGHT_COLORS,
  tone: toneOf,
  scale: 1,
  dark: false,
  pixelRatio: 2,
};

describe("suggestionMark and nativePillLook", () => {
  it("draws an agent's mark with nothing behind it", () => {
    expect(
      suggestionMark(
        GLYPH.AGENT,
        { kind: CHIP_MARK.HARNESS, harness: MODEL_PROVIDER.ANTHROPIC },
        PREVIEW_LOOK,
      ),
    ).toEqual({
      kind: "tile",
      size: expect.any(Number),
      ink: PREVIEW_LOOK.colors.TEXT,
      mark: { asset: HARNESS_MARK_ASSET[MODEL_PROVIDER.ANTHROPIC], side: expect.any(Number) },
    });
  });

  it.each([
    [true, STATUS_TONE.COMPLETE],
    [false, STATUS_TONE.NEUTRAL],
  ])("draws a machine as a muted glyph with its status in a dot, online %s", (online, tone) => {
    const mark = machineChipMark({ platform: DEVICE_PLATFORM.DARWIN, online });

    expect(suggestionMark(GLYPH.MAC, mark, PREVIEW_LOOK)).toMatchObject({
      kind: "glyph",
      ink: PREVIEW_LOOK.colors.TEXT_MUTED,
      dot: { ink: PREVIEW_LOOK.tone(tone) },
    });

    const pill = nativePillLook(
      mentionPill("Studio", "mention://machine/5c2e8a71-4b9d-4f36-a0e2-7d1b3c5e9f48"),
      { repository: null, now: 1_000, zone: "UTC" },
      toneOf,
      false,
      () => mark,
      () => undefined,
    );

    expect(pill).toMatchObject({ dot: toneOf(tone) });
    expect(pill.tint).toBeUndefined();
  });

  it("maps provider, automation, and app-icon marks for mention rows instead of falling back to generic glyphs", () => {
    expect(
      suggestionMark(
        GLYPH.PLUG,
        { kind: CHIP_MARK.PROVIDER, provider: INTEGRATION_PROVIDER.GITHUB },
        PREVIEW_LOOK,
      ),
    ).toMatchObject({
      kind: "glyph",
      asset: INTEGRATION_MARK_ASSET[INTEGRATION_PROVIDER.GITHUB],
      original: true,
    });

    expect(
      suggestionMark(
        GLYPH.AUTOMATION,
        {
          kind: CHIP_MARK.AUTOMATION,
          firing: { kind: FIRING_MARK.PROVIDER, provider: INTEGRATION_PROVIDER.LINEAR },
          working: false,
        },
        PREVIEW_LOOK,
      ),
    ).toMatchObject({
      kind: "glyph",
      asset: INTEGRATION_MARK_ASSET[INTEGRATION_PROVIDER.LINEAR],
      original: true,
    });

    expect(
      suggestionMark(
        GLYPH.COMPUTER_USE,
        { kind: CHIP_MARK.APP_ICON, app: "Figma", icon: "data:image/png;base64,abc" },
        PREVIEW_LOOK,
      ),
    ).toMatchObject({
      kind: "face",
      picture: "data:image/png;base64,abc",
    });
  });

  it("carries person face, agent harness, task status tint, and provider asset onto composer pills", () => {
    const reading = { repository: null, now: 1_000, zone: "UTC" };

    const personMark: ChipMarkOf = () => ({
      kind: CHIP_MARK.FACE,
      name: "Ada Lovelace",
      picture: undefined,
    });

    expect(
      nativePillLook(
        mentionPill("Ada Lovelace", "https://vespin.dev/stage/person/u-ada"),
        reading,
        toneOf,
        false,
        personMark,
        () => undefined,
      ),
    ).toMatchObject({
      faceLetter: "A",
      faceRound: true,
    });

    const harnessMark: ChipMarkOf = () => ({
      kind: CHIP_MARK.HARNESS,
      harness: MODEL_PROVIDER.ANTHROPIC,
    });

    expect(
      nativePillLook(
        mentionPill("Build invites", "https://vespin.dev/stage/agent/a-1"),
        reading,
        toneOf,
        false,
        harnessMark,
        () => undefined,
      ),
    ).toMatchObject({
      glyph: HARNESS_MARK_ASSET[MODEL_PROVIDER.ANTHROPIC],
    });

    const taskMark: ChipMarkOf = () => ({
      kind: CHIP_MARK.GLYPH,
      glyph: GLYPH.STATUS_IN_PROGRESS,
      tone: STATUS_TONE.WORKING,
    });

    expect(
      nativePillLook(
        mentionPill("Teammate invites", "https://vespin.dev/stage/task/t-1"),
        reading,
        toneOf,
        false,
        taskMark,
        () => undefined,
      ),
    ).toMatchObject({
      glyph: GLYPH.STATUS_IN_PROGRESS,
      tint: toneOf(STATUS_TONE.WORKING),
    });
  });
});

function wordsOf(node: PreviewNode): readonly string[] {
  if (node.kind === "text") {
    if (Predicate.isString(node.words)) return [node.words];

    const joined = node.words.flatMap((piece) => ("words" in piece ? [piece.words] : [])).join("");

    return joined === "" ? [] : [joined];
  }

  if (node.kind === "column" || node.kind === "row" || node.kind === "wrap" || node.kind === "pill")
    return node.nodes.flatMap(wordsOf);

  return [];
}

function pillsIn(node: PreviewNode): readonly Extract<PreviewNode, { readonly kind: "pill" }>[] {
  if (node.kind === "pill") return [node];

  if (node.kind === "column" || node.kind === "row" || node.kind === "wrap")
    return node.nodes.flatMap(pillsIn);

  return [];
}

function facesIn(node: PreviewNode): readonly Extract<PreviewNode, { readonly kind: "face" }>[] {
  if (node.kind === "face") return [node];

  if (node.kind === "column" || node.kind === "row" || node.kind === "wrap")
    return node.nodes.flatMap(facesIn);

  return [];
}

function hasSpacer(node: PreviewNode): boolean {
  if (node.kind === "spacer") return true;

  if (node.kind === "column" || node.kind === "row" || node.kind === "wrap" || node.kind === "pill")
    return node.nodes.some(hasSpacer);

  return false;
}

describe("pull request preview opener", () => {
  const AVATAR = "https://avatars.githubusercontent.com/u/583231?v=4";

  function openerFaces(preview: ReturnType<typeof pullRequestChipPreview>) {
    expect(preview).toBeDefined();

    return preview === undefined ? [] : facesIn(previewTree(preview, PREVIEW_LOOK).root);
  }

  it("draws the author's GitHub avatar beside who opened it, or their initial without one", () => {
    const synced = openerFaces(
      pullRequestChipPreview({
        page: PAGE,
        standing: STANDING,
        synced: { ...SYNCED, author: "octo-dev", authorAvatarUrl: AVATAR, authorBot: false },
      }),
    );

    const read = openerFaces(
      pullRequestChipPreview({
        page: PAGE,
        standing: { ...STANDING, opener: { login: "octo-dev", bot: false, avatarUrl: AVATAR } },
      }),
    );

    for (const faces of [synced, read]) {
      expect(faces).toHaveLength(1);
      expect(faces[0]?.letter).toBe("O");
      expect(faces[0]?.picture).toMatch(/^https:\/\/avatars\.githubusercontent\.com\/u\/583231\?/);
    }

    expect(openerFaces(pullRequestChipPreview({ page: PAGE, standing: STANDING }))).toMatchObject([
      { letter: "O", picture: undefined },
    ]);
  });
});

describe("suggestion faces", () => {
  it("draws a Slack person's own picture in the @ menu, and none from an unknown host", () => {
    const pictured = (picture: string) =>
      suggestionMark(GLYPH.PERSON, { kind: CHIP_MARK.FACE, name: "Ada", picture }, PREVIEW_LOOK);

    expect(pictured("https://avatars.slack-edge.com/ada_72.png")).toMatchObject({
      picture: expect.stringMatching(/^https:\/\/avatars\.slack-edge\.com\/ada_72\.png/),
    });
    expect(pictured("https://pictures.example.com/ada.png")).toMatchObject({ picture: undefined });
  });
});

describe("card faces", () => {
  const avatar = "https://avatars.githubusercontent.com/u/583231";

  const manager = {
    face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.BLUE, emoji: "📱" },
    harness: MODEL_PROVIDER.ANTHROPIC,
  };

  const said = { at: 1, media: [], named: new Map(), drawn: [] };

  const lettersIn = (preview: RowPreview) =>
    facesIn(previewTree(preview, PREVIEW_LOOK).root).map(({ letter }) => letter);

  it("draws the picture of whoever started a manager beside their name", () => {
    const starter = (picture: string | undefined) =>
      facesIn(
        previewTree(
          managerPreview({
            name: "Release manager",
            face: manager.face,
            status: AGENT_STATUS.COMPLETED,
            archived: false,
            movedAt: 1,
            startedBy: { id: "user-1", name: "Ada", picture, you: true, at: 1 },
            counts: [],
          }),
          PREVIEW_LOOK,
        ).root,
      )[1];

    expect(starter(avatar)?.picture).toMatch(
      /^https:\/\/avatars\.githubusercontent\.com\/u\/583231/u,
    );
    expect(starter(undefined)).toMatchObject({
      letter: "A",
      hue: tileHue("user-1", false),
      picture: undefined,
    });
  });

  it("draws a manager's own face on task and thread cards, and a Slack writer's picture", () => {
    expect(
      lettersIn(
        taskPreview({
          name: "Invites",
          status: TASK_STATUS.IN_PROGRESS,
          needsYou: 0,
          agents: [{ id: "a", name: "Release", status: AGENT_STATUS.COMPLETED, ...manager }],
        }),
      ),
    ).toEqual(["📱"]);

    const slackPicture = "https://avatars.slack-edge.com/2026/ada_72.png";

    const messages = previewMessages(
      [
        { ...said, id: "1", words: "Ready", writer: { name: "Release", agent: true } },
        { ...said, id: "2", words: "Ship", writer: { name: "Ada", agent: false, slackPicture } },
      ],
      () => undefined,
      manager,
    );

    const thread = facesIn(
      previewTree(threadPreview({ title: "Ship", messages }), PREVIEW_LOOK).root,
    );

    expect(thread.map(({ letter }) => letter)).toEqual(["📱", "A"]);
    expect(thread[1]?.picture).toMatch(/^https:\/\/avatars\.slack-edge\.com\//u);
  });
});

describe("previewTree hover card layout", () => {
  it("says when a held agent's or Manager's limit resets, in place of Working", () => {
    const held = "At usage limit. Resets 5:00 PM";

    const agent = previewTree(
      agentPreview({
        name: "Build invites",
        status: AGENT_STATUS.RUNNING,
        held,
        runsOn: "",
        waiting: 0,
      }),
      PREVIEW_LOOK,
    );

    const manager = previewTree(
      managerPreview({
        name: "Billing manager",
        face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.BLUE },
        status: AGENT_STATUS.RUNNING,
        held,
        archived: false,
        runStartedAt: 1_000,
        movedAt: 1_000,
        counts: [],
      }),
      PREVIEW_LOOK,
    );

    expect(wordsOf(agent.root)).toEqual(["Build invites", held]);
    expect(wordsOf(manager.root)).toEqual(["Billing manager", held]);
  });

  it("matches desktop hover cards across task, agent, manager, thread, and pull request previews", () => {
    const task = previewTree(
      taskPreview({
        name: "Teammate invitations",
        status: TASK_STATUS.IN_PROGRESS,
        taskKey: "STAG-42",
        repository: "vespin",
        needsYou: 2,
        agents: [
          {
            id: "a-1",
            name: "Build invites",
            harness: MODEL_PROVIDER.ANTHROPIC,
            status: AGENT_STATUS.RUNNING,
          },
        ],
      }),
      PREVIEW_LOOK,
    );

    expect(pillsIn(task.root)).toEqual([]);
    expect(hasSpacer(task.root)).toBe(true);
    expect(wordsOf(task.root)).toEqual([
      "Teammate invitations",
      "In progress · STAG-42 · vespin",
      "2 need you",
      "Build invites",
    ]);

    const agent = previewTree(
      agentPreview({
        name: "Build invites",
        harness: MODEL_PROVIDER.ANTHROPIC,
        status: AGENT_STATUS.RUNNING,
        task: { name: "Teammate invitations", status: TASK_STATUS.IN_PROGRESS },
        model: "Claude Opus",
        runsOn: "Cloud",
        runsOnGlyph: GLYPH.CLOUD,
        waiting: 1,
        step: "Running unit tests",
        pullRequest: {
          number: 131,
          state: PULL_REQUEST_STATE.OPEN,
          checks: CHECK_SUMMARY.FAILING,
        },
      }),
      PREVIEW_LOOK,
    );

    expect(pillsIn(agent.root)).toEqual([]);
    expect(hasSpacer(agent.root)).toBe(true);
    expect(wordsOf(agent.root)).toEqual([
      "Build invites",
      "Claude Opus",
      "Working",
      "Cloud",
      "#131",
      "Teammate invitations",
      "1 needs you",
      "Running unit tests",
    ]);

    const manager = previewTree(
      managerPreview({
        name: "iOS engineer",
        face: {
          character: MANAGER_FACE_CHARACTER.CAT,
          color: MANAGER_FACE_COLOR.BLUE,
          emoji: "📱",
        },
        status: AGENT_STATUS.COMPLETED,
        archived: false,
        movedAt: 1_000,
        model: "Gemini 4",
        counts: [
          { count: 2, label: MANAGER_CARD_WORDS.WAITING },
          { count: 3, label: MANAGER_CARD_WORDS.AT_WORK },
        ],
      }),
      PREVIEW_LOOK,
    );

    expect(pillsIn(manager.root)).toEqual([]);
    expect(hasSpacer(manager.root)).toBe(true);
    expect(wordsOf(manager.root)).toEqual([
      "iOS engineer",
      "Gemini 4",
      "Idle · ",
      "Waiting on you",
      "2",
      "Agents at work",
      "3",
    ]);

    const thread = previewTree(
      threadPreview({
        title: "Need sign-off on preview cards",
        task: { name: "Teammate invitations", status: TASK_STATUS.IN_PROGRESS },
        messages: [],
      }),
      PREVIEW_LOOK,
    );

    expect(pillsIn(thread.root)).toEqual([]);
    expect(wordsOf(thread.root)).toEqual([
      "Need sign-off on preview cards",
      "Teammate invitations",
    ]);

    const managerThread = previewTree(
      threadPreview({
        title: "Who reviews #128?",
        messages: [
          {
            id: "message-1",
            writer: { name: "iOS engineer" },
            agent: {
              harness: MODEL_PROVIDER.ANTHROPIC,
              face: {
                character: MANAGER_FACE_CHARACTER.CAT,
                color: MANAGER_FACE_COLOR.BLUE,
                emoji: "📱",
              },
            },
            at: 1_000,
            words: "Merge it now?",
          },
        ],
      }),
      PREVIEW_LOOK,
    );

    expect(facesIn(managerThread.root).map(({ letter }) => letter)).toEqual(["📱"]);

    const pr = pullRequestChipPreview({ page: PAGE, standing: STANDING, synced: SYNCED });

    expect(pr).toBeDefined();

    if (pr !== undefined) {
      const prTree = previewTree(pr, PREVIEW_LOOK);
      const branchPills = pillsIn(prTree.root);

      expect(branchPills.map((pill) => wordsOf(pill).join(" "))).toEqual(["main", "agent/resend"]);
      expect(branchPills[0]).toMatchObject({
        corner: RADIUS.S,
        fill: LIGHT_COLORS.FILL_STRONG,
      });
      expect(hasSpacer(prTree.root)).toBe(true);
      expect(wordsOf(prTree.root)).toEqual([
        "Let an owner resend an expired invite",
        "relay#131 · ",
        "Open",
        "Checks failing",
        "main",
        "←",
        "agent/resend",
        "+21",
        "−4",
        "across 3 files",
        "Opened by octo-dev",
      ]);
    }
  });

  it("says whose a machine is, whether it is online, and what agents may do on it", () => {
    const wordsIn = (preview: RowPreview) => wordsOf(previewTree(preview, PREVIEW_LOOK).root);

    expect(
      wordsIn(
        machinePreview({
          name: "Studio",
          machine: {
            platform: DEVICE_PLATFORM.DARWIN,
            online: true,
            whose: "Ada Lovelace",
            commandMode: MACHINE_COMMAND_MODE.ASK,
            computerUse: false,
          },
          unlisted: false,
        }),
      ),
    ).toEqual([
      "Studio",
      "Ada Lovelace",
      "Online",
      MACHINE_CARD_WORDS.COMMANDS,
      MACHINE_COMMAND_MODE_LABEL[MACHINE_COMMAND_MODE.ASK],
      MACHINE_CARD_WORDS.COMPUTER_USE,
      "Off",
    ]);
    expect(wordsIn(machinePreview({ name: "Studio", unlisted: true }))).toEqual([
      "Studio",
      MACHINE_CARD_WORDS.UNLISTED,
    ]);
  });

  it("colors a pull request pill in a draft from the standing its page reads", () => {
    const page = "https://github.com/ada/relay/pull/131";
    const pill = mentionPill("relay#131", page);
    const reading = { repository: null, now: 1_000, zone: "UTC" };
    const toneOf = (tone: string) => `tone-${tone}`;

    expect(pillGithubPages([pill, pill], reading)).toEqual([page]);

    const shouted = mentionPill("relay#131", page.replace("github.com", "GITHUB.COM"));

    expect(pillGithubPages([shouted], reading)).toHaveLength(1);
    expect(
      nativePillLook(pill, reading, toneOf, false, undefined, (asked) =>
        asked === page ? STANDING : undefined,
      ),
    ).toMatchObject({ words: "#131", tint: toneOf(STATUS_TONE.COMPLETE) });
  });
});
