// @vitest-environment jsdom

import { mount } from "@repo/ui/testing/mount";
import { act, createElement } from "react";
import { expect, test } from "vitest";
import { fakeAppPlatform } from "../testing/app-platform.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { IosAppSection } from "./ios-app-section.js";

const TESTFLIGHT_URL = "https://testflight.apple.com/join/GFCeHZ9K";

test("the iOS row draws a QR code and opens TestFlight from its one link", () => {
  const opened: string[] = [];
  fakeAppPlatform({ openWeb: (url) => opened.push(url) });
  const container = mount(withQueryClient(createElement(IosAppSection)));
  const presses = container.querySelectorAll<HTMLElement>("a, button");
  const link = container.querySelector("a");

  expect(container.querySelector("svg > title")?.textContent).toBe("TestFlight QR code");
  expect(Array.from(presses, (press) => press.textContent)).toEqual(["TestFlight"]);
  expect(link?.href).toBe(TESTFLIGHT_URL);

  act(() => link?.click());

  expect(opened).toEqual([TESTFLIGHT_URL]);
});
