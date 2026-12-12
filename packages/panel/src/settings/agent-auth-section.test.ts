// @vitest-environment jsdom

import assert from "node:assert/strict";
import { LIVE_READ } from "@repo/features/live-wire";
import { PROVIDER_KEY_REJECTION } from "@repo/features/provider-key-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { type AnyAct, FAKE_ANSWER, type FakeActAnswer, fakeActs } from "../testing/app-bridge.js";
import { handState, signedInAs } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { AgentConnectSection } from "./agent-auth-section.js";

const ACCOUNT = { id: "user-dana", email: "dana@example.com", name: "Dana" };

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

function typeInto(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

test("a key the provider rejects stays open while it is checked, then shows the refusal under the field", async () => {
  const saved = Promise.withResolvers<FakeActAnswer>();
  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> =>
      request.kind === ACT_KIND.PROVIDER_KEYS_SAVE
        ? saved.promise
        : Promise.resolve({ status: FAKE_ANSWER.DONE, value: undefined }),
  });
  handState(
    {},
    {
      account: signedInAs(ACCOUNT).account,
      [LIVE_READ.PROVIDER_KEYS]: { [ACCOUNT.id]: { rows: { keys: [] } } },
    },
  );

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(createElement(AgentConnectSection, { onConnected: () => undefined })),
    ),
  );

  const add = await vi.waitFor(() => {
    const press = container.querySelector<HTMLButtonElement>('button[aria-label="Add to Cursor"]');
    assert.ok(press);

    return press;
  });

  act(() => add.click());

  const field = container.querySelector<HTMLInputElement>('input[type="password"]');
  assert.ok(field);
  act(() => typeInto(field, `crsr_${"a".repeat(48)}`));
  act(() => field.form?.requestSubmit());

  await vi.waitFor(() =>
    assert.equal(container.querySelector('[role="status"]')?.textContent, "Checking"),
  );
  assert.equal(field.isConnected, true);

  await act(async () =>
    saved.resolve({
      status: FAKE_ANSWER.DONE,
      value: { keys: [], rejected: PROVIDER_KEY_REJECTION.INVALID },
    }),
  );

  await vi.waitFor(() => assert.match(container.textContent ?? "", /didn't accept this key/));
  assert.equal(field.isConnected, true);
  assert.equal(document.activeElement, field);
  assert.equal(field.selectionStart, 0);
  assert.equal(field.selectionEnd, field.value.length);
});

function found<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`${what} is not drawn`);

  return value;
}

function drawConnect(sent: AnyAct[]): HTMLElement {
  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      sent.push(request);

      return Promise.resolve({
        status: FAKE_ANSWER.DONE,
        value: request.kind === ACT_KIND.PROVIDER_KEYS_SAVE ? { keys: [] } : undefined,
      });
    },
  });
  handState(
    {},
    {
      account: signedInAs(ACCOUNT).account,
      [LIVE_READ.PROVIDER_KEYS]: { [ACCOUNT.id]: { rows: { keys: [] } } },
    },
  );

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(createElement(AgentConnectSection, { onConnected: () => undefined })),
    ),
  );

  return container;
}

async function chooseAdd(container: HTMLElement, harness: string, item: string): Promise<void> {
  const add = await vi.waitFor(() =>
    found(
      container.querySelector<HTMLButtonElement>(`button[aria-label="Add to ${harness}"]`),
      "the Add press",
    ),
  );

  act(() => add.click());

  const choice = await vi.waitFor(() =>
    found(
      [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find(
        (each) => each.textContent === item,
      ),
      item,
    ),
  );

  act(() => choice.click());
}

test("a custom endpoint asks for its base URL first and saves the auth token through it", async () => {
  const sent: AnyAct[] = [];
  const container = drawConnect(sent);

  await chooseAdd(container, "Claude", "Custom endpoint");

  const baseUrl = await vi.waitFor(() =>
    found(container.querySelector<HTMLInputElement>('input[type="url"]'), "the base URL field"),
  );

  expect(document.activeElement).toBe(baseUrl);
  expect(baseUrl.getAttribute("aria-required")).toBe("true");

  const tokenField = found(
    container.querySelector<HTMLInputElement>('input[type="password"]'),
    "the auth token field",
  );

  expect(container.textContent).toContain("Auth token");

  act(() => typeInto(tokenField, "gateway-token"));
  act(() => tokenField.form?.requestSubmit());

  await vi.waitFor(() =>
    expect(container.textContent).toContain("Enter an http or https address."),
  );
  expect(sent.some((each) => each.kind === ACT_KIND.PROVIDER_KEYS_SAVE)).toBe(false);

  act(() => typeInto(baseUrl, "https://litellm.example.com"));
  expect(container.querySelectorAll('[data-state="done"]').length).toBe(1);
  act(() => typeInto(baseUrl, ""));
  expect(container.querySelectorAll('[data-state="done"]').length).toBe(0);
  act(() => typeInto(baseUrl, "https://litellm.example.com"));
  act(() => tokenField.form?.requestSubmit());

  await vi.waitFor(() =>
    expect(sent.find((each) => each.kind === ACT_KIND.PROVIDER_KEYS_SAVE)?.payload).toEqual({
      provider: "anthropic",
      key: "gateway-token",
      baseUrl: "https://litellm.example.com",
    }),
  );
});

test("a plain API key opens without a base URL field", async () => {
  const container = drawConnect([]);

  await chooseAdd(container, "Claude", "API key");

  await vi.waitFor(() => expect(container.querySelector('input[type="password"]')).not.toBeNull());
  expect(container.querySelector('input[type="url"]')).toBeNull();
  expect(container.textContent).not.toContain("Auth token");
});
