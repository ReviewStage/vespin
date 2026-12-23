import { expect, test } from "vitest";
import { HOST_CAPABILITY } from "./capabilities.js";
import { COMMIT_AUTHOR, type CommitAuthor } from "./commit-author.js";
import { KEEP_AWAKE, type KeepAwake } from "./keep-awake.js";
import { APP_SETTING_SCHEMA, SETTING_SECTION, SETTING_TIER, SETTINGS_PAGE } from "./schema.js";
import {
  APP_SETTING_DEFAULTS,
  describedSettings,
  type SettingsRowsInput,
  settingFromOption,
  settingRowsForPage,
  snapshotAccountPreferences,
} from "./schema-access.js";
import { tieredSettingOf } from "./setting-tiers.js";
import { SOUND_WHEN, type SoundWhen } from "./sound-when.js";
import { settingsView } from "./testing.js";
import { tipsSeenFrom, tipsSeenWith } from "./tips.js";

test("nothing a setting says about itself names a credential or its shape", () => {
  const forbidden = [/sk-/i, /_API_KEY/, /secret/i, /token/i, /password/i];

  for (const entry of describedSettings(settingsView())) {
    const lines = [entry.label, entry.detail ?? "", entry.value];

    for (const line of lines) {
      for (const pattern of forbidden) {
        expect(line, `${entry.id} says "${line}"`).not.toMatch(pattern);
      }
    }
  }
});

test("a tip dismissed on one device stays dismissed after another device's settings merge in", () => {
  const thisDevice = { tipsSeen: tipsSeenWith(undefined, "tip-on-this-device") };
  const otherDevice = { tipsSeen: tipsSeenWith(undefined, "tip-on-other-device") };

  const merged = snapshotAccountPreferences(otherDevice, true, thisDevice);

  expect(tipsSeenFrom(merged.tipsSeen)).toEqual(["tip-on-other-device", "tip-on-this-device"]);
});

test("the Sounds switch reads either sound value as on, and turning it on plays in the background", () => {
  const rowsInput = (soundWhen: SoundWhen | undefined): SettingsRowsInput => ({
    settings: settingsView({ soundWhen }),
    accountDrawn: true,
    capabilities: [],
  });

  const switchOf = (soundWhen: SoundWhen | undefined) => {
    const row = settingRowsForPage(
      SETTINGS_PAGE.PREFERENCES,
      SETTING_SECTION.NOTIFICATIONS,
      rowsInput(soundWhen),
    ).find((candidate) => candidate.field === "soundWhen");

    return { value: row?.control?.value, turns: row?.control?.switch };
  };

  const on = (soundWhen: SoundWhen | undefined) => {
    const { value, turns } = switchOf(soundWhen);

    return value !== turns?.off;
  };

  expect([undefined, ...Object.values(SOUND_WHEN)].map(on)).toEqual([true, false, true, true]);

  const turns = switchOf(SOUND_WHEN.OFF).turns;

  expect(turns && settingFromOption("soundWhen", turns.on, rowsInput(SOUND_WHEN.OFF))).toBe(
    SOUND_WHEN.BACKGROUND,
  );
  expect(turns && settingFromOption("soundWhen", turns.off, rowsInput(SOUND_WHEN.ALWAYS))).toBe(
    SOUND_WHEN.OFF,
  );
});

test("the keep-awake switch reads every value but never as on, and writes working or never", () => {
  const rowsInput = (keepAwake: KeepAwake | undefined): SettingsRowsInput => ({
    settings: settingsView({ keepAwake }),
    accountDrawn: true,
    capabilities: [HOST_CAPABILITY.DESKTOP_APP],
  });

  const switchOf = (keepAwake: KeepAwake | undefined) => {
    const row = settingRowsForPage(
      SETTINGS_PAGE.THIS_MAC,
      SETTING_SECTION.MAIN,
      rowsInput(keepAwake),
    ).find((candidate) => candidate.field === "keepAwake");

    return { value: row?.control?.value, turns: row?.control?.switch };
  };

  const on = (keepAwake: KeepAwake | undefined) => {
    const { value, turns } = switchOf(keepAwake);

    return value !== turns?.off;
  };

  expect([undefined, KEEP_AWAKE.NEVER, KEEP_AWAKE.WORKING, KEEP_AWAKE.PLUGGED_IN].map(on)).toEqual([
    true,
    false,
    true,
    true,
  ]);

  const turns = switchOf(KEEP_AWAKE.NEVER).turns;

  expect(turns && settingFromOption("keepAwake", turns.on, rowsInput(KEEP_AWAKE.NEVER))).toBe(
    KEEP_AWAKE.WORKING,
  );
  expect(turns && settingFromOption("keepAwake", turns.off, rowsInput(KEEP_AWAKE.PLUGGED_IN))).toBe(
    KEEP_AWAKE.NEVER,
  );
});

test("Commit author offers two choices, and a member holding a dropped one still sees and keeps it", () => {
  const { page, section } = APP_SETTING_SCHEMA.commitAuthor;

  const pickerOf = (commitAuthor: CommitAuthor | undefined) =>
    settingRowsForPage(page, section, {
      settings: settingsView({ commitAuthor }),
      accountDrawn: true,
      capabilities: [],
    }).find((candidate) => candidate.field === "commitAuthor")?.control;

  const offered = (commitAuthor: CommitAuthor | undefined) =>
    pickerOf(commitAuthor)?.options.map((option) => option.label);

  expect(offered(undefined)).toEqual(["You, Vespin co-author", "You"]);
  expect(offered(COMMIT_AUTHOR.DEVELOPER)).toEqual(["You, Vespin co-author", "You"]);
  expect(offered(COMMIT_AUTHOR.APP_WITH_DEVELOPER)).toEqual([
    "You, Vespin co-author",
    "You",
    "Vespin, you co-author",
  ]);
  expect(pickerOf(COMMIT_AUTHOR.APP)?.value).toBe(COMMIT_AUTHOR.APP);
  expect(offered(COMMIT_AUTHOR.APP)).toEqual(["You, Vespin co-author", "You", "Vespin"]);
});

test("managersPickModel defaults to on, renders bespoke under Model, and is an ask-tier preference setting", () => {
  expect(APP_SETTING_DEFAULTS.managersPickModel).toBe(true);
  expect(
    settingRowsForPage(SETTINGS_PAGE.AGENTS, SETTING_SECTION.AGENT_PREFERENCES, {
      settings: settingsView(),
      accountDrawn: true,
      capabilities: [],
    }).some((row) => row.field === "managersPickModel"),
  ).toBe(false);
  expect(tieredSettingOf("managersPickModel")?.tier).toBe(SETTING_TIER.ASK);
});
