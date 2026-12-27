import { expect, test } from "vitest";
import { SETTING_SECTION, SETTINGS_PAGE } from "./schema.js";
import { settingRowsForPage } from "./schema-access.js";
import { settingOptionGroups } from "./setting-option-groups.js";
import { settingsView } from "./testing.js";

function voiceGroups(query: string) {
  const [row] = settingRowsForPage(SETTINGS_PAGE.AGENTS, SETTING_SECTION.VOICE, {
    settings: settingsView(),
    accountDrawn: true,
    capabilities: [],
  });

  return settingOptionGroups(row?.control?.options ?? [], query).map(({ title, options }) => ({
    title,
    options: options.map(({ label, tag }) => [label, tag]),
  }));
}

test("every voice stands once, under its own language or accent", () => {
  const groups = voiceGroups("");
  const titles = groups.map(({ title }) => title);
  const labels = groups.flatMap(({ options }) => options.map(([label]) => label));

  expect(titles[0]).toBe("English");
  expect(new Set(titles).size).toBe(titles.length);
  expect(new Set(labels).size).toBe(31);
  expect(labels).toHaveLength(31);
});

test("a search finds a voice by its name or its group", () => {
  const british = [{ title: "British English", options: [["Vesper", "Masculine"]] }];

  expect(voiceGroups("brit")).toEqual(british);
  expect(voiceGroups("  VESPER english ")).toEqual(british);
  expect(voiceGroups("klingon")).toEqual([]);
});
