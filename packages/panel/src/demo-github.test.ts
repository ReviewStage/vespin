// @vitest-environment jsdom

import { PUBLIC_DEMO_RUN } from "@repo/host/fixture-stage";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { useCopyToast, useGitHubLinkCopy } from "./copy-feedback.js";
import { AccountMark } from "./settings/workspace-github-accounts.js";
import { copyingInto, fakeAppPlatform } from "./testing/app-platform.js";
import { stateWith } from "./testing/app-state.js";
import { withQueryClient, writeAppState } from "./testing/copy-feedback.js";

afterEach(() => {
  document.body.innerHTML = "";
});

test("the demo draws a GitHub account by its initials and opens the invite for Copy GitHub link, while other copies still copy", () => {
  const copied: string[] = [];
  const uninstall = fakeAppPlatform(copyingInto(copied));
  const idle = stateWith({}, {});

  writeAppState({ ...idle, run: { ...idle.run, fixtureMode: true, ...PUBLIC_DEMO_RUN } });

  let copy: ((words: string, label: string) => void) | undefined;
  let copyLink: ((url: string) => void) | undefined;

  function Probe(): React.JSX.Element {
    copy = useCopyToast();
    copyLink = useGitHubLinkCopy();

    return createElement(AccountMark, { login: "daniel" });
  }

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  act(() => root.render(withQueryClient(createElement(Probe))));
  act(() => copyLink?.("https://github.com/daniel/relay/pull/128"));
  act(() => copy?.("https://github.com/daniel", "Address copied"));

  expect([...container.querySelectorAll("img")].map((each) => each.src)).toEqual([]);
  expect(container.textContent).toContain("D");
  expect(copied).toEqual(["https://github.com/daniel"]);

  act(() => root.unmount());
  uninstall();
});
