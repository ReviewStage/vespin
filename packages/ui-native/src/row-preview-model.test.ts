import { CHECK_SUMMARY, PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { FIRING_MARK } from "@repo/features/automation-firing-mark";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { type LinkStanding, PULL_REQUEST_MOMENT } from "@repo/features/link-standing-model";
import { LINK_CHIP, linkChipOf, mentionWrittenTitle } from "@repo/features/mention-link";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { mentionPill } from "@repo/features/pill-words";
import { describe, expect, it } from "vitest";
import { CHIP_MARK, type ChipMarkOf } from "./chip-mark-model.js";
import { GLYPH } from "./glyph.js";
import { INTEGRATION_MARK_ASSET } from "./integration-marks.js";
import { HARNESS_MARK_ASSET } from "./mark-look.js";
import { nativePillLook } from "./pill-look.js";
import { type PreviewLook, pullRequestChipPreview, suggestionMark } from "./row-preview-model.js";
import { BRAND_COLOR } from "./tokens/brand-colors.js";
import { STATUS_TONE, type StatusTone } from "./tokens/status-tone.js";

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
      opener: "octo-dev",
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
      ),
    ).toMatchObject({
      glyph: GLYPH.STATUS_IN_PROGRESS,
      tint: toneOf(STATUS_TONE.WORKING),
    });
  });
});
