// @vitest-environment jsdom

import { act, createElement } from "react";
import { expect, test } from "vitest";
import { mount } from "../../testing/mount.js";
import { OutsideLink } from "../text-link/outside-link.js";
import { TextPopover } from "./text-popover.js";

test("clicking opens the popover and keeps links inside it clickable", () => {
  const opened: string[] = [];

  mount(
    createElement(TextPopover, {
      label: "Not working?",
      children: createElement(OutsideLink, {
        href: "https://chatgpt.com/settings/security",
        open: (href) => {
          opened.push(href);
        },
        children: "ChatGPT Settings → Security",
      }),
    }),
  );

  const trigger = document.querySelector<HTMLButtonElement>("button");
  expect(trigger?.textContent).toBe("Not working?");
  expect(document.querySelector("a")).toBeNull();

  act(() => {
    trigger?.click();
  });

  const link = document.querySelector<HTMLAnchorElement>("a");
  expect(link?.getAttribute("href")).toBe("https://chatgpt.com/settings/security");

  act(() => {
    link?.click();
  });

  expect(opened).toEqual(["https://chatgpt.com/settings/security"]);
});

test("uses the dialog layer when mounted inside a modal dialog", () => {
  mount(
    createElement(
      "div",
      { "aria-modal": "true" },
      createElement(TextPopover, {
        label: "Not working?",
        children: "Turn on device code authorization.",
      }),
    ),
  );

  const trigger = document.querySelector<HTMLButtonElement>("button");
  act(() => {
    trigger?.click();
  });

  const positioner = document.querySelector<HTMLElement>("[data-layer]");
  expect(positioner?.getAttribute("data-layer")).toBe("dialog");
});
