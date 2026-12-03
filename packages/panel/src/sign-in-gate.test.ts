// @vitest-environment jsdom

import assert from "node:assert/strict";
import {
  ACCOUNT_PROVIDER,
  ACCOUNT_STATUS,
  type AccountProvider,
  type AccountSnapshot,
} from "@repo/credentials/snapshot";
import { type ShownFailureSentry, sendShownFailure } from "@repo/features/shown-failure";
import { SIGN_IN_FAILURE } from "@repo/features/words";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, test } from "vitest";
import { installShownFailureReporter } from "./failure-report.js";
import { SignInGate } from "./sign-in-gate.js";
import { fakeAppBridge } from "./testing/app-bridge.js";
import { testQueryClientNow } from "./testing/copy-feedback.js";

const ignore = () => undefined;
const SIGNED_OUT: AccountSnapshot = { status: ACCOUNT_STATUS.SIGNED_OUT };

/** Every root a test mounted, unmounted after it so nothing it started outlives it. */
const mounted: Root[] = [];

beforeEach(() => {
  window.localStorage.clear();
  fakeAppBridge({});
});

afterEach(() => {
  act(() => {
    for (const root of mounted.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
});

function mount(element: React.ReactElement): HTMLElement {
  return mountRoot(element).container;
}

/** A mounted root, kept so the test can draw it again with what main announces next. */
function mountRoot(element: React.ReactElement) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mounted.push(root);
  act(() => root.render(element));

  return { container, root };
}

function gate(
  props: Partial<Parameters<typeof SignInGate>[0]> = {},
): React.ReactElement<Parameters<typeof SignInGate>[0]> {
  return createElement(SignInGate, {
    account: SIGNED_OUT,
    onBegin: ignore,
    onCancel: ignore,
    ...props,
  });
}

function buttons(container: HTMLElement): HTMLButtonElement[] {
  return [...container.querySelectorAll("button")];
}

function button(container: HTMLElement, words: string): HTMLButtonElement {
  const found = buttons(container).find((each) => each.textContent === words);
  assert.ok(found, `a "${words}" button is drawn`);

  return found;
}

test("each provider's button begins that provider's sign-in", () => {
  const pressed: AccountProvider[] = [];
  const container = mount(gate({ onBegin: (provider) => pressed.push(provider) }));
  act(() => button(container, "Continue with Google").click());
  act(() => button(container, "Continue with GitHub").click());
  assert.deepEqual(pressed, [ACCOUNT_PROVIDER.GOOGLE, ACCOUNT_PROVIDER.GITHUB]);
});

test("a sign-in that ended without landing is reported once, under why it ended", () => {
  const codes: unknown[] = [];

  const recording: ShownFailureSentry = {
    captureException: () => "",
    logger: {
      warn: (_message, attributes) => codes.push(attributes["failure.code"]),
      error: (_message, attributes) => codes.push(attributes["failure.code"]),
    },
    getActiveSpan: () => undefined,
    getCurrentScope: () => ({
      getPropagationContext: () => ({ traceId: "0af7651916cd43dd8448eb211c80319c" }),
    }),
  };

  const uninstall = installShownFailureReporter(
    (report) => sendShownFailure(recording, report),
    testQueryClientNow(),
  );

  try {
    const { root } = mountRoot(gate({ failure: SIGN_IN_FAILURE.TIMED_OUT }));
    // A draw for any other reason, with the same failure still shown, reports nothing more.
    act(() =>
      root.render(gate({ failure: SIGN_IN_FAILURE.TIMED_OUT, lastUsed: ACCOUNT_PROVIDER.GITHUB })),
    );
  } finally {
    uninstall();
  }

  assert.deepEqual(codes, [SIGN_IN_FAILURE.TIMED_OUT]);
});

test("the waited button keeps the reader's focus and refuses its press", () => {
  const pressed: AccountProvider[] = [];

  const container = mount(
    gate({ waiting: ACCOUNT_PROVIDER.GITHUB, onBegin: (provider) => pressed.push(provider) }),
  );

  const waited = button(container, "Waiting for browser");
  act(() => waited.focus());
  act(() => waited.click());
  assert.ok(document.activeElement === waited, "the waited button holds the focus");
  assert.deepEqual(pressed, []);
});
