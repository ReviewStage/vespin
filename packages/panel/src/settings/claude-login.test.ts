// @vitest-environment jsdom

import { AGENT_CALL_FAILURE, type ClaudeLoginFinishAnswerView } from "@repo/features/agent-view";
import { CLAUDE_LOGIN } from "@repo/features/provider-key-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type AnyAct, FAKE_ANSWER, type FakeActAnswer, fakeActs } from "../testing/app-bridge.js";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { handState } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { SHOWN_WORKSPACE } from "../testing/shown-workspace.js";
import { ClaudeLogin } from "./claude-login.js";
import { KeysWorkspaceProvider } from "./keys-workspace.js";

const CODE = "code#state";

let sent: AnyAct[] = [];
let root: Root;

const sentOf = (kind: AnyAct["kind"]) => sent.filter((one) => one.kind === kind);

function openLogin(answers: {
  readonly startFails?: number;
  readonly finish?: ClaudeLoginFinishAnswerView;
}) {
  const done = vi.fn();
  let failing = answers.startFails ?? 0;

  fakeActs({
    act: (asked): Promise<FakeActAnswer> => {
      sent.push(asked);

      switch (asked.kind) {
        case ACT_KIND.CLAUDE_LOGIN_START: {
          const count = sentOf(ACT_KIND.CLAUDE_LOGIN_START).length;
          failing -= 1;

          return Promise.resolve({
            status: FAKE_ANSWER.DONE,
            value:
              failing >= 0
                ? { failure: AGENT_CALL_FAILURE.UNANSWERED }
                : {
                    authorizeUrl: `https://claude.example/authorize?${count}`,
                    challengeToken: `challenge-${count}`,
                  },
          });
        }

        case ACT_KIND.CLAUDE_LOGIN_FINISH:
          return Promise.resolve({
            status: FAKE_ANSWER.DONE,
            value: answers.finish ?? { outcome: CLAUDE_LOGIN.CONNECTED },
          });
        default:
          return Promise.resolve({ status: FAKE_ANSWER.UNKNOWN_ACT });
      }
    },
  });
  act(() =>
    root.render(
      withQueryClient(
        createElement(
          KeysWorkspaceProvider,
          { value: SHOWN_WORKSPACE },
          createElement(ClaudeLogin, { landing: { add: true }, onDone: done }),
        ),
      ),
    ),
  );

  return done;
}

const found = <Value>(read: () => Value | null | undefined): Promise<Value> =>
  act(() =>
    vi.waitFor(() => {
      const value = read();

      if (value === null || value === undefined) throw new Error("not drawn yet");

      return value;
    }),
  );

const codeField = () => found(() => document.querySelector("input"));

const linkTo = () => document.querySelector("a")?.getAttribute("href");

async function sendCode(): Promise<void> {
  const field = await codeField();
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, CODE);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  act(() => field.form?.requestSubmit());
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

test("the code is handed back with the challenge it was started with", async () => {
  const done = openLogin({});
  await sendCode();
  await act(() => vi.waitFor(() => expect(done).toHaveBeenCalled()));

  expect(sent).toEqual([
    {
      kind: ACT_KIND.CLAUDE_LOGIN_START,
      payload: { add: true, workspaceId: SHOWN_WORKSPACE },
    },
    {
      kind: ACT_KIND.CLAUDE_LOGIN_FINISH,
      payload: { challengeToken: "challenge-1", code: CODE, workspaceId: SHOWN_WORKSPACE },
    },
  ]);
});

test.each([
  {
    finish: { outcome: CLAUDE_LOGIN.REFUSED },
    words: "Claude didn't take this code. Sign in again for a new one.",
  },
  { finish: { outcome: CLAUDE_LOGIN.UNREACHABLE }, words: "Couldn't reach Claude. Try again." },
  {
    finish: { failure: AGENT_CALL_FAILURE.UNANSWERED },
    words: "Couldn't finish signing in. Try again.",
  },
])("$words keeps the link and the pasted code", async ({ finish, words }) => {
  const done = openLogin({ finish });
  await sendCode();
  await act(() => vi.waitFor(() => expect(document.body.textContent).toContain(words)));

  expect((await codeField()).value).toBe(CODE);
  expect(linkTo()).toBe("https://claude.example/authorize?1");
  expect(sentOf(ACT_KIND.CLAUDE_LOGIN_START)).toHaveLength(1);
  expect(done).not.toHaveBeenCalled();
});

test("a lapsed sign-in says so over a new link and an empty field", async () => {
  openLogin({ finish: { outcome: CLAUDE_LOGIN.EXPIRED } });
  await sendCode();
  await act(() => vi.waitFor(() => expect(linkTo()).toBe("https://claude.example/authorize?2")));

  expect(document.body.textContent).toContain("That sign-in lapsed. Sign in again for a new code.");
  expect((await codeField()).value).toBe("");
});

test("a start that failed is tried again on a press", async () => {
  openLogin({ startFails: 1 });
  const retry = await found(() => document.querySelector("button"));
  expect(document.body.textContent).toContain("Couldn't start Claude's sign-in. Try again.");

  act(() => retry.click());
  await codeField();
  expect(linkTo()).toBe("https://claude.example/authorize?2");
});
