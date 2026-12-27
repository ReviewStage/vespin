// @vitest-environment jsdom

import { AGENT_CALL_FAILURE, type GeminiPlanPollAnswerView } from "@repo/features/agent-view";
import {
  GEMINI_PLAN_LOGIN,
  GEMINI_PLAN_REFUSAL,
  geminiPlanRefusalMessage,
} from "@repo/features/provider-key-wire";
import { VERB } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type AnyAct, FAKE_ANSWER, type FakeActAnswer, fakeActs } from "../testing/app-bridge.js";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { handState } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { SHOWN_WORKSPACE } from "../testing/shown-workspace.js";
import { GeminiPlanLogin } from "./gemini-plan-login.js";
import { KeysWorkspaceProvider } from "./keys-workspace.js";

const LOGIN = { loginId: "login-1", intervalSeconds: 3, expiresAt: Date.UTC(2026, 11, 23, 19) };

const LOGIN_URL = "https://accounts.google.com/o/oauth2/auth?state=abc";

let sent: AnyAct["kind"][] = [];
let root: Root;

function answered(kind: AnyAct["kind"], code: GeminiPlanPollAnswerView): FakeActAnswer {
  switch (kind) {
    case ACT_KIND.GEMINI_PLAN_START:
      return { status: FAKE_ANSWER.DONE, value: { ...LOGIN, loginUrl: LOGIN_URL } };
    case ACT_KIND.GEMINI_PLAN_CODE:
      return { status: FAKE_ANSWER.DONE, value: code };
    case ACT_KIND.GEMINI_PLAN_WAIT:
      return { status: FAKE_ANSWER.DONE, value: { outcome: GEMINI_PLAN_LOGIN.CONNECTED } };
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

async function codeEntered(code: GeminiPlanPollAnswerView, onDone: () => void): Promise<void> {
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
          createElement(GeminiPlanLogin, { landing: {}, onDone }),
        ),
      ),
    ),
  );

  const field = await codeField();
  expect(sent).toEqual([ACT_KIND.GEMINI_PLAN_START]);

  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
      field,
      "4/code",
    );
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  act(() => field.form?.requestSubmit());
}

test.each([
  { code: { outcome: GEMINI_PLAN_LOGIN.CONNECTED }, waits: [] },
  { code: { outcome: GEMINI_PLAN_LOGIN.SIGNING_IN }, waits: [ACT_KIND.GEMINI_PLAN_WAIT] },
  { code: { failure: AGENT_CALL_FAILURE.UNANSWERED }, waits: [ACT_KIND.GEMINI_PLAN_WAIT] },
])(
  "a login waiting for its code is not polled, and one whose code answers $code finishes",
  async ({ code, waits }) => {
    const done = vi.fn();
    await codeEntered(code, done);
    await act(() => vi.waitFor(() => expect(done).toHaveBeenCalled()));

    expect(sent).toEqual([ACT_KIND.GEMINI_PLAN_START, ACT_KIND.GEMINI_PLAN_CODE, ...waits]);
  },
);

test.each([
  {
    answer: "names its cause",
    message: geminiPlanRefusalMessage(GEMINI_PLAN_REFUSAL.CODE_REJECTED),
    shown: "Google did not accept that code. It was incomplete, expired, or already used.",
  },
  {
    answer: "says nothing more",
    message: undefined,
    shown: "Gemini did not sign in with that code.",
  },
])(
  "a refused code whose answer $answer shows it and offers a retry",
  async ({ message, shown }) => {
    const refused = { outcome: GEMINI_PLAN_LOGIN.REFUSED };
    await codeEntered(message === undefined ? refused : { ...refused, message }, vi.fn());

    await act(() => vi.waitFor(() => expect(document.body.textContent).toContain(shown)));
    expect(document.body.textContent).toContain(VERB.TRY_AGAIN);
  },
);
