// @vitest-environment jsdom

import { mount } from "@repo/ui/testing/mount";
import { act, createElement } from "react";
import { expect, test } from "vitest";
import { fakeAppPlatform } from "../testing/app-platform.js";
import { GitHubStarSection } from "./github-star-section.js";

const REPOSITORY_URL = "https://github.com/stageinc/vespin";

test("the star row opens the repository on GitHub from its one link", () => {
  const opened: string[] = [];
  fakeAppPlatform({ openGitHub: (url) => opened.push(url) });
  const container = mount(createElement(GitHubStarSection));
  const link = container.querySelector("a");

  expect(container.textContent).toContain("Star on GitHub");
  expect(link?.querySelector(".lucide-star")).not.toBeNull();
  expect(link?.href).toBe(REPOSITORY_URL);

  act(() => link?.click());

  expect(opened).toEqual([REPOSITORY_URL]);
});
