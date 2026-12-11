// @vitest-environment jsdom

import assert from "node:assert/strict";
import { LIVE_READ } from "@repo/features/live-wire";
import { PROVIDER_KEY_REJECTION } from "@repo/features/provider-key-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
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

test("a key the provider rejects keeps its card open with the refusal under the field", async () => {
  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> =>
      Promise.resolve(
        request.kind === ACT_KIND.PROVIDER_KEYS_SAVE
          ? {
              status: FAKE_ANSWER.DONE,
              value: { keys: [], rejected: PROVIDER_KEY_REJECTION.INVALID },
            }
          : { status: FAKE_ANSWER.DONE, value: undefined },
      ),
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

  await vi.waitFor(() => assert.match(container.textContent ?? "", /didn't accept this key/));
  assert.equal(field.isConnected, true);
  assert.equal(document.activeElement, field);
});
