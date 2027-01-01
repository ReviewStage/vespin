import "../src/app/app.css";
import { ROW_SEARCH } from "@repo/features/search-score";
import { ChipPopover, SettingsDialog, SettingsRow, SettingsSection } from "@repo/ui";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";
import { page as browserPage } from "vitest/browser";

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

const MACHINE_ROW = 3;

const machine = () =>
  h(ChipPopover, {
    label: "Machine",
    glyph: null,
    words: "Cloud",
    title: "Where this agent works",
    facts: [{ label: "Status", icon: null, value: "Off" }],
    menu: {
      rows: Array.from({ length: 8 }, (_, at) => ({ id: `${at}`, label: `Machine ${at}` })),
      search: ROW_SEARCH,
      noMatch: "No machines",
    },
  });

test("opening a chip's menu leaves the scrolled settings dialog behind it where it was", async () => {
  await browserPage.viewport(1280, 760);
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  onTestFinished(() => act(() => root.unmount()));

  act(() =>
    root.render(
      h(SettingsDialog, {
        open: true,
        title: "Manager settings",
        sections: [{ id: "general", title: "General", icon: null }],
        current: "general",
        onChoose: () => undefined,
        onDismiss: () => undefined,
        children: h(
          SettingsSection,
          null,
          Array.from({ length: 30 }, (_, at) =>
            h(SettingsRow, {
              key: at,
              label: `Row ${at}`,
              children: at === MACHINE_ROW ? machine : () => null,
            }),
          ),
        ),
      }),
    ),
  );

  const page = document.querySelector(".ui-settings-page");
  const chip = document.querySelector<HTMLElement>('[aria-label="Machine: Cloud"]');

  if (page === null || chip === null) throw new Error("The settings dialog drew no machine chip");
  page.scrollTop = 120;
  const chipTop = chip.getBoundingClientRect().top;

  chip.click();

  await expect
    .poll(() => document.activeElement?.closest('[aria-label="Where this agent works"]') ?? null)
    .not.toBeNull();
  expect(page.scrollTop).toBe(120);
  expect(chip.getBoundingClientRect().top).toBe(chipTop);
});
