// @vitest-environment jsdom

import { RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
} from "@repo/features/provider-key-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, type ComponentProps, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { fakeActPort } from "../testing/app-bridge.js";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { signedInAs, stateWith } from "../testing/app-state.js";
import { withQueryClient, writeAppState } from "../testing/copy-feedback.js";
import { inShown, inShownWorkspace } from "../testing/shown-workspace.js";
import { AgentContextRing } from "./agent-context.js";

const ACCOUNT = { id: "user-dana", email: "dana@example.com", name: "Dana" };
const PLAN_ID = "plan-codex";

function holdPlan(usedPercent: number): void {
  const subscription = {
    id: PLAN_ID,
    position: 0,
    provider: PROVIDER_KEY_PROVIDER.OPENAI,
    kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
    hint: "ChatGPT",
    addedAt: 0,
    statusAt: 0,
    status: PROVIDER_KEY_STATUS.VERIFIED,
    forAgents: true,
    usageWindows: [{ usedPercent, windowMins: 300 }],
  };

  writeAppState(
    stateWith(
      {},
      {
        account: signedInAs(ACCOUNT).account,
        [LIVE_READ.PROVIDER_KEYS]: {
          [ACCOUNT.id]: inShown({ rows: { keys: [], subscriptions: [subscription] } }),
        },
      },
    ),
  );
}

function Ring(
  props: Omit<ComponentProps<typeof AgentContextRing>, "open" | "onOpenChange">,
): React.JSX.Element {
  const [open, onOpenChange] = useState(false);

  return createElement(AgentContextRing, { ...props, open, onOpenChange });
}

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
});

test("each opening of Usage reads the plans again, and none is read while it is closed", async () => {
  fakeAppPlatform(QUIET_PANEL);
  holdPlan(62);
  const reread = vi.fn(async () => holdPlan(100));
  fakeActPort({ [ACT_KIND.PROVIDER_KEYS_RETRY]: reread });
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() =>
    root?.render(
      withQueryClient(
        inShownWorkspace(
          createElement(Ring, {
            context: {
              windowTokens: 200_000,
              compactionThresholdTokens: 160_000,
              inputTokens: 50_000,
              outputTokens: 1_000,
              estimated: { systemPromptTokens: 0, toolDefinitionTokens: 0, briefTokens: 0 },
              measuredAt: 0,
            },
            brief: undefined,
            spending: {
              usage: undefined,
              payer: AGENT_PAYER.CHATGPT_SUBSCRIPTION,
              payerSubscriptionId: PLAN_ID,
              spender: {
                provider: MODEL_PROVIDER.OPENAI,
                runtime: RUNNER_HARNESS.CODEX,
                manager: false,
              },
              owner: undefined,
            },
          }),
        ),
      ),
    ),
  );
  const press = () => act(() => host.querySelector("button")?.click());

  expect(reread).not.toHaveBeenCalled();
  press();
  await vi.waitFor(() => expect(document.body.textContent).toContain("100%"));
  expect(document.body.textContent).not.toContain("62%");
  expect(reread).toHaveBeenCalledTimes(1);

  press();
  press();
  await vi.waitFor(() => expect(reread).toHaveBeenCalledTimes(2));
});
