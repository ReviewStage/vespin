import { expect, test } from "vitest";
import { SETTING_SECTION, SETTINGS_PAGE } from "./schema.js";
import {
  describedSettings,
  type SettingsRowsInput,
  settingFromOption,
  settingRowsForPage,
  snapshotAccountPreferences,
} from "./schema-access.js";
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

  expect([undefined, ...Object.values(SOUND_WHEN)].map(on)).toEqual([false, false, true, true]);

  const turns = switchOf(SOUND_WHEN.OFF).turns;

  expect(turns && settingFromOption("soundWhen", turns.on, rowsInput(SOUND_WHEN.OFF))).toBe(
    SOUND_WHEN.BACKGROUND,
  );
  expect(turns && settingFromOption("soundWhen", turns.off, rowsInput(SOUND_WHEN.ALWAYS))).toBe(
    SOUND_WHEN.OFF,
  );
});
