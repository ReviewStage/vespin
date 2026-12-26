// @vitest-environment jsdom

import { AGENT_CALL_FAILURE, type PlanLoginPollAnswerView } from "@repo/features/agent-view";
import { PLAN_LOGIN, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { type AnyAct, FAKE_ANSWER, type FakeActAnswer, fakeActs } from "../testing/app-bridge.js";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { handState } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { SHOWN_WORKSPACE } from "../testing/shown-workspace.js";
import { KeysWorkspaceProvider } from "./keys-workspace.js";
import { PlanLogin } from "./plan-login.js";

const LOGIN = { loginId: "login-1", intervalSeconds: 3, expiresAt: Date.UTC(2026, 11, 23, 19) };

const LOGIN_URL = "https://example.com/oauth/authorize?state=abc";

const PROVIDERS = [
  {
    provider: PROVIDER_KEY_PROVIDER.GOOGLE,
    link: "Sign in with Google",
    start: ACT_KIND.GEMINI_PLAN_START,
    code: ACT_KIND.GEMINI_PLAN_CODE,
    wait: ACT_KIND.GEMINI_PLAN_WAIT,
  },
  {
    provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
    link: "Sign in with Claude",
    start: ACT_KIND.CLAUDE_PLAN_START,
    code: ACT_KIND.CLAUDE_PLAN_CODE,
    wait: ACT_KIND.CLAUDE_PLAN_WAIT,
  },
] as const;

let sent: AnyAct["kind"][] = [];
let root: Root;

function answered(kind: AnyAct["kind"], code: PlanLoginPollAnswerView): FakeActAnswer {
  switch (kind) {
    case ACT_KIND.GEMINI_PLAN_START:
    case ACT_KIND.CLAUDE_PLAN_START:
      return { status: FAKE_ANSWER.DONE, value: { ...LOGIN, loginUrl: LOGIN_URL } };
    case ACT_KIND.GEMINI_PLAN_CODE:
    case ACT_KIND.CLAUDE_PLAN_CODE:
      return { status: FAKE_ANSWER.DONE, value: code };
    case ACT_KIND.GEMINI_PLAN_WAIT:
    case ACT_KIND.CLAUDE_PLAN_WAIT:
      return { status: FAKE_ANSWER.DONE, value: { outcome: PLAN_LOGIN.CONNECTED } };
    default:
      return { status: FAKE_ANSWER.UNKNOWN_ACT };
  }
}

async function codeField(): Promise<HTMLInputElement> {
  return await act(() =>
    vi.waitFor(() => {
      const field = document.querySelector("input");

      if (field === null) throw new Error("no code field yet");

      return field;
    }),
  );
}

beforeEach(() => {
  sent = [];
  fakeAppPlatform(QUIET_PANEL);
  handState({});
  root = createRoot(document.body.appendChild(document.createElement("div")));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

describe.each(PROVIDERS)("$provider", ({ provider, link, ...acts }) => {
  test.each([
    { code: { outcome: PLAN_LOGIN.CONNECTED }, waited: false },
    { code: { outcome: PLAN_LOGIN.SIGNING_IN }, waited: true },
    { code: { failure: AGENT_CALL_FAILURE.UNANSWERED }, waited: true },
  ])(
    "a login waiting for its code is not polled, and one whose code answers $code finishes",
    async ({ code, waited }) => {
      const done = vi.fn();
      fakeActs({
        act: ({ kind }) => {
          sent.push(kind);

          return Promise.resolve(answered(kind, code));
        },
      });
      act(() =>
        root.render(
          withQueryClient(
            createElement(
              KeysWorkspaceProvider,
              { value: SHOWN_WORKSPACE },
              createElement(PlanLogin, { provider, landing: {}, onDone: done }),
            ),
          ),
        ),
      );

      const field = await codeField();
      expect(sent).toEqual([acts.start]);
      expect(document.querySelector(`a[href="${LOGIN_URL}"]`)?.textContent).toBe(link);

      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
          field,
          "4/code",
        );
        field.dispatchEvent(new Event("input", { bubbles: true }));
      });
      act(() => field.form?.requestSubmit());
      await act(() => vi.waitFor(() => expect(done).toHaveBeenCalled()));

      expect(sent).toEqual([acts.start, acts.code, ...(waited ? [acts.wait] : [])]);
    },
  );
});
