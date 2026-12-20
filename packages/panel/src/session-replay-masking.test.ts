// @vitest-environment jsdom

import assert from "node:assert/strict";
import { PRODUCT_PLATFORM } from "@repo/features/analytics";
import { afterEach, expect, test, vi } from "vitest";
import { sessionReplay } from "./session-replay.js";

type Mask = (name: string, value: string, element?: Element) => string;

const client = {
  init: vi.fn(),
  opt_in_capturing: vi.fn(),
  register: vi.fn(),
  identify: vi.fn(),
  startSessionRecording: vi.fn(),
  opt_out_capturing: () => expect.unreachable("a recording opts nobody out"),
  reset: () => expect.unreachable("a recording resets nobody"),
  group: () => expect.unreachable("a recording with no workspace groups nothing"),
  resetGroups: () => expect.unreachable("a recording with no workspace ungroups nothing"),
  setPersonProperties: () => expect.unreachable("a recording sets no person's properties"),
  unsetPersonProperties: () => expect.unreachable("a recording unsets no person's properties"),
  stopSessionRecording: () => expect.unreachable("a recording is not stopped here"),
};

afterEach(() => {
  vi.clearAllMocks();
  delete window.__PosthogExtensions__;
});

async function mask(): Promise<Mask> {
  window.__PosthogExtensions__ = { initSessionRecording: () => undefined };
  sessionReplay({
    platform: PRODUCT_PLATFORM.DESKTOP,
    projectApiKey: () => "test-project-key",
    host: { api: "https://us.i.posthog.com", ui: "https://us.posthog.com" },
    address: "app://desktop/panel",
    namesOwnAddress: () => false,
    importRecorder: () => Promise.resolve(undefined),
    importClient: () => Promise.resolve(client),
  })({ permitted: true, appVersion: "0.0.0", packaged: true, accountId: "user-1" });
  await vi.waitFor(() => expect(client.init).toHaveBeenCalledOnce());

  // SAFETY: `init` is handed the client's options second, as PostHog's own signature takes them.
  const options = client.init.mock.calls[0]?.[1] as {
    session_recording: { maskAttributeFn: Mask };
  };

  return options.session_recording.maskAttributeFn;
}

test("a recording asterisks every attribute it does not lay out by, those that carry words, names, and ids among them", async () => {
  const masked = await mask();
  const row = document.createElement("div");

  for (const name of [
    "title",
    "aria-label",
    "aria-valuetext",
    "alt",
    "placeholder",
    "src",
    "srcset",
    "content",
    "data-value",
    "data-threads",
    "id",
    "aria-labelledby",
    "for",
    "name",
    "value",
    "xlink:href",
    "rr_src",
    "download",
  ]) {
    assert.equal(masked(name, "acme/launch", row), "***********", name);
  }

  const address = `data:image/png;base64,${"A".repeat(100_000)}`;
  assert.equal(masked("src", address, document.createElement("img")), "****************");
});

test("a recording leaves the attributes it lays out by, a link's address only where it is an icon's or a stylesheet's, and an id only where an icon draws through it", async () => {
  const masked = await mask();
  const svg = (tag: string) => document.createElementNS("http://www.w3.org/2000/svg", tag);
  assert.equal(masked("class", "ui-one-line"), "ui-one-line");
  assert.equal(masked("style", "width: 40%;"), "width: 40%;");
  assert.equal(masked("role", "menuitem"), "menuitem");
  assert.equal(masked("aria-expanded", "true"), "true");
  assert.equal(masked("data-ui-theme", "dark"), "dark");
  assert.equal(masked("viewBox", "0 0 16 16", svg("svg")), "0 0 16 16");
  assert.equal(masked("rr_width", "120px"), "120px");
  assert.equal(masked("_cssText", ".row { margin: 0; }"), ".row { margin: 0; }");
  assert.equal(
    masked("href", "https://x.test/?t=1", document.createElement("a")),
    "****************",
  );
  assert.equal(masked("href", "#glyph", svg("use")), "#glyph");
  assert.equal(masked("id", "glyph", svg("symbol")), "glyph");
  assert.equal(masked("id", "glyph", document.createElement("div")), "*****");
  assert.equal(masked("id", "root", document.createElement("div")), "root");
});

test("a recording shows a field's placeholder where the words around the field show, and masks it where they are private", async () => {
  const masked = await mask();
  document.body.innerHTML = `
    <label>Search <input placeholder="Search tabs"></label>
    <div><textarea placeholder="Tell us more"></textarea></div>
    <div><div contenteditable="true"><p class="is-empty" data-placeholder="Write the description"></p></div></div>
    <span class="contents replay-private"><input placeholder="saved key 4f2a"></span>
    <span class="contents" data-replay-mask=""><textarea placeholder="Ask Ada"></textarea></span>
  `;

  const [search, mine, line, secret, draft] = [...document.querySelectorAll("input, textarea, p")];

  expect(masked("placeholder", "Search tabs", search)).toBe("Search tabs");
  expect(masked("placeholder", "Tell us more", mine)).toBe("Tell us more");
  expect(masked("data-placeholder", "Write the description", line)).toBe("Write the description");
  expect(masked("placeholder", "saved key 4f2a", secret)).toBe("**************");
  expect(masked("placeholder", "Ask Ada", draft)).toBe("*******");
  expect(masked("value", "hunter2", search)).toBe("*******");
});
