import assert from "node:assert/strict";
import { afterEach, it } from "@effect/vitest";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
} from "@repo/features/provider-key-wire";
import type { WireBoundaryInput } from "@repo/wire";
import { Effect } from "effect";
import { expect } from "vitest";
import { ACCOUNT_ASK_ACT_KIND } from "../contract/index.js";
import { hostActPort } from "../testing/host-act-port.js";
import type { ActSender } from "./base.js";
import type { TestActPort } from "./testing.js";

const PANEL: ActSender = { sender: Symbol("panel"), panel: true };
const OTHER_WINDOW: ActSender = { sender: Symbol("takeover"), panel: false };

const SIGNED_IN = {
  status: ACCOUNT_STATUS.SIGNED_IN,
  id: "user-dana",
  email: "dana@example.com",
  provider: ACCOUNT_PROVIDER.GITHUB,
} as const;

const PROVIDER_KEY = "sk-proj-synthetic-00000000000000000000abcd";

const KEPT = {
  provider: PROVIDER_KEY_PROVIDER.OPENAI,
  hint: "sk-proj-…abcd",
  addedAt: 1,
  status: PROVIDER_KEY_STATUS.VERIFIED,
  statusAt: 1,
};

const REFUSAL = {
  [ACCOUNT_ASK_ACT_KIND.PROVIDER_KEYS_SAVE]: "Couldn't save your API key on this system.",
  [ACCOUNT_ASK_ACT_KIND.PROVIDER_KEYS_REMOVE]: "Couldn't remove your API key on this system.",
  [ACCOUNT_ASK_ACT_KIND.PROVIDER_KEYS_FOR_AGENTS]:
    "Couldn't change your plan's default on this system.",
  [ACCOUNT_ASK_ACT_KIND.CHATGPT_DEVICE_START]: "Couldn't start connecting Codex on this system.",
  [ACCOUNT_ASK_ACT_KIND.CHATGPT_DEVICE_WAIT]: "Couldn't wait for Codex on this system.",
  [ACCOUNT_ASK_ACT_KIND.CHATGPT_DEVICE_CANCEL]: "Couldn't stop connecting Codex on this system.",
  [ACCOUNT_ASK_ACT_KIND.GITHUB_TOKEN_SAVE]: "Could not save your GitHub token on this system.",
  [ACCOUNT_ASK_ACT_KIND.GITHUB_TOKEN_REMOVE]: "Could not remove your GitHub token on this system.",
  [ACCOUNT_ASK_ACT_KIND.MEMORIES_FORGET]: "Could not forget that memory on this system.",
  [ACCOUNT_ASK_ACT_KIND.DICTATION_TRANSCRIBE]: "Could not transcribe the recording on this system.",
} as const;

const KEYS_IN = "workspace-a";

const ASKS: readonly {
  readonly kind: keyof typeof REFUSAL;
  readonly payload: WireBoundaryInput;
}[] = [
  {
    kind: ACCOUNT_ASK_ACT_KIND.PROVIDER_KEYS_SAVE,
    payload: { provider: PROVIDER_KEY_PROVIDER.OPENAI, key: PROVIDER_KEY, workspaceId: KEYS_IN },
  },
  {
    kind: ACCOUNT_ASK_ACT_KIND.PROVIDER_KEYS_REMOVE,
    payload: {
      provider: PROVIDER_KEY_PROVIDER.OPENAI,
      kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
      workspaceId: KEYS_IN,
    },
  },
  {
    kind: ACCOUNT_ASK_ACT_KIND.PROVIDER_KEYS_FOR_AGENTS,
    payload: {
      provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
      kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
      forAgents: false,
      workspaceId: KEYS_IN,
    },
  },
  { kind: ACCOUNT_ASK_ACT_KIND.CHATGPT_DEVICE_START, payload: { workspaceId: KEYS_IN } },
  {
    kind: ACCOUNT_ASK_ACT_KIND.CHATGPT_DEVICE_WAIT,
    payload: { loginId: "login-1", intervalSeconds: 5 },
  },
  { kind: ACCOUNT_ASK_ACT_KIND.CHATGPT_DEVICE_CANCEL, payload: { loginId: "login-1" } },
  {
    kind: ACCOUNT_ASK_ACT_KIND.GITHUB_TOKEN_SAVE,
    payload: { token: "synthetic-classic-token-0000000000wxyz" },
  },
  { kind: ACCOUNT_ASK_ACT_KIND.GITHUB_TOKEN_REMOVE, payload: undefined },
  {
    kind: ACCOUNT_ASK_ACT_KIND.MEMORIES_FORGET,
    payload: { workspaceId: "workspace-1", id: "8a1f2c3d-4e5f-4a6b-9c7d-8e9f0a1b2c3d" },
  },
  {
    kind: ACCOUNT_ASK_ACT_KIND.DICTATION_TRANSCRIBE,
    payload: { audio: "GkXfow==", durationMs: 1200, keywords: ["Vespin"] },
  },
];

function asksSent<Request extends { readonly method: string }>(requests: readonly Request[]) {
  return requests.filter((request) => request.method !== "GET");
}

const ports: TestActPort<unknown>[] = [];

afterEach(() => {
  for (const port of ports.splice(0)) port.close();
});

it.effect(
  "a window that is not a panel, and a frame this build does not trust, are refused every account ask in the ask's own words, a provider key among them, and the service is not asked",
  () =>
    Effect.gen(function* () {
      const { port, requests } = yield* hostActPort({ account: SIGNED_IN });
      const refused = [];

      for (const ask of ASKS) {
        refused.push(yield* port.perform(ask, OTHER_WINDOW));
        refused.push(yield* port.perform(ask, PANEL, { trusted: false }));
      }

      assert.deepEqual(
        refused,
        ASKS.flatMap((ask) => [{ refused: REFUSAL[ask.kind] }, { refused: REFUSAL[ask.kind] }]),
      );
      assert.ok(!JSON.stringify(refused).includes(PROVIDER_KEY));
      assert.deepEqual(asksSent(requests), []);
    }),
);

it.effect(
  "a panel's ask reaches the service once with its payload, and the panel hears what the service answered, the key never coming back",
  () =>
    Effect.gen(function* () {
      const { port, requests } = yield* hostActPort({
        account: SIGNED_IN,
        respond: () => Response.json({ keys: [KEPT] }),
      });

      const saved = yield* port.perform(
        {
          kind: ACCOUNT_ASK_ACT_KIND.PROVIDER_KEYS_SAVE,
          payload: {
            provider: PROVIDER_KEY_PROVIDER.OPENAI,
            key: PROVIDER_KEY,
            workspaceId: KEYS_IN,
          },
        },
        PANEL,
      );

      assert.deepEqual(saved, { answer: { keys: [KEPT] } });

      const copy = {
        sourceWorkspaceId: "workspace-b",
        sourceCredentialId: "engineering",
        providers: [PROVIDER_KEY_PROVIDER.OPENAI],
        workspaceId: KEYS_IN,
      };

      const copied = yield* port.perform(
        { kind: ACCOUNT_ASK_ACT_KIND.PROVIDER_KEYS_SAVE, payload: copy },
        PANEL,
      );

      expect(copied).toEqual({ answer: { keys: [KEPT] } });
      assert.deepEqual(
        asksSent(requests).map((request) => [request.method, request.body]),
        [
          [
            "PUT",
            JSON.stringify({
              workspaceId: KEYS_IN,
              provider: PROVIDER_KEY_PROVIDER.OPENAI,
              key: PROVIDER_KEY,
            }),
          ],
          ["POST", JSON.stringify(copy)],
        ],
      );
    }),
);
