// @vitest-environment jsdom

import { PRODUCT_PLATFORM } from "@repo/features/analytics";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { afterEach, expect, test, vi } from "vitest";
import { sessionReplay } from "./session-replay.js";

type Mask = (name: string, value: string, element?: Element) => string;

const client = {
  init: vi.fn(),
  opt_in_capturing: vi.fn(),
  capture: () => expect.unreachable("a recording counts no product event"),
  identify: vi.fn(),
  startSessionRecording: vi.fn(),
  opt_out_capturing: () => expect.unreachable("a recording opts nobody out"),
  reset: () => expect.unreachable("a recording resets nobody"),
  group: () => expect.unreachable("a recording with no workspace groups nothing"),
  resetGroups: () => expect.unreachable("a recording with no workspace ungroups nothing"),
  set_config: vi.fn(),
  resetPersonPropertiesForFlags: vi.fn(),
  getEarlyAccessFeatures: () => expect.unreachable("a recording lists no features"),
  updateEarlyAccessFeatureEnrollment: () => expect.unreachable("a recording enrolls nobody"),
  has_opted_out_capturing: () => false,
  isFeatureEnabled: () => false,
  onFeatureFlags: () => () => undefined,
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
  }).apply({
    permitted: true,
    flags: true,
    appVersion: "0.0.0",
    packaged: true,
    accountId: "user-1",
  });
  await vi.waitFor(() => expect(client.init).toHaveBeenCalledOnce());

  // SAFETY: `init` is handed the client's options second, as PostHog's own signature takes them.
  const options = client.init.mock.calls[0]?.[1] as {
    session_recording: { maskAttributeFn: Mask };
  };

  return options.session_recording.maskAttributeFn;
}

test("a recording masks the attributes that carry words or addresses, on any element", async () => {
  const masked = await mask();
  const row = document.createElement("div");

  for (const name of [
    "title",
    "aria-label",
    "aria-description",
    "aria-valuetext",
    "alt",
    "src",
    "srcset",
    "content",
    "data-value",
    "data-file",
    "data-task-id",
    "data-message-id",
    "data-call-id",
    "data-place-key",
    "data-thread",
    "value",
    "href",
    "xlink:href",
    "rr_src",
    "rr_dataURL",
    "download",
  ]) {
    expect(masked(name, "acme/launch", row), name).toBe("***********");
  }

  const address = `data:image/png;base64,${"A".repeat(100_000)}`;
  expect(masked("src", address, document.createElement("img"))).toBe("****************");
});

test("a recording leaves layout attributes, and an address only where an icon or a stylesheet draws through it", async () => {
  const masked = await mask();
  const svg = (tag: string) => document.createElementNS("http://www.w3.org/2000/svg", tag);

  for (const [name, value] of [
    ["class", "ui-one-line"],
    ["style", "width: 40%;"],
    ["role", "menuitem"],
    ["aria-expanded", "true"],
    ["data-ui-theme", "dark"],
    ["rr_width", "120px"],
    ["_cssText", ".row { margin: 0; }"],
  ] as const) {
    expect(masked(name, value, document.createElement("div")), name).toBe(value);
  }

  expect(masked("href", "https://x.test/?t=1", document.createElement("a"))).toBe(
    "****************",
  );
  expect(masked("href", "#glyph", svg("use"))).toBe("#glyph");
});

test("a recording shows a field's placeholder and an element's id except under the private mark", async () => {
  const masked = await mask();
  document.body.innerHTML = `
    <label>Search <input placeholder="Search tabs"></label>
    <div class="${REPLAY_PRIVATE}"><h2 id="quarterly-roadmap"></h2><input placeholder="saved key 4f2a"></div>
  `;

  const [search, secret] = [...document.querySelectorAll("input")];

  expect(masked("placeholder", "Search tabs", search)).toBe("Search tabs");
  expect(masked("placeholder", "saved key 4f2a", secret)).toBe("**************");
  expect(masked("id", "quarterly-roadmap", document.querySelector("h2") ?? undefined)).toBe(
    "****************",
  );
});
