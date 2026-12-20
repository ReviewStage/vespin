// @vitest-environment jsdom

import { RUN_PROFILE } from "@repo/host/app-state";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { useCopyToast } from "./copy-feedback.js";
import { AccountMark } from "./settings/workspace-github-accounts.js";
import { copyingInto, fakeAppPlatform } from "./testing/app-platform.js";
import { stateWith } from "./testing/app-state.js";
import { withQueryClient, writeAppState } from "./testing/copy-feedback.js";

afterEach(() => {
  document.body.innerHTML = "";
});

test("the demo draws a GitHub account by its initials and copies no GitHub link, so nothing reaches GitHub", () => {
  const copied: string[] = [];
  const uninstall = fakeAppPlatform(copyingInto(copied));
  const idle = stateWith({}, {});

  writeAppState({ ...idle, run: { ...idle.run, profile: RUN_PROFILE.DEMO, fixtureMode: true } });

  let copy: ((words: string, label: string) => void) | undefined;

  function Probe(): React.JSX.Element {
    copy = useCopyToast();

    return createElement(AccountMark, { login: "daniel" });
  }

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  act(() => root.render(withQueryClient(createElement(Probe))));
  act(() => copy?.("https://github.com/daniel/relay/pull/128", "Link copied"));

  expect([...container.querySelectorAll("img")].map((each) => each.src)).toEqual([]);
  expect(container.textContent).toContain("D");
  expect(copied).toEqual([]);

  act(() => root.unmount());
  uninstall();
});
