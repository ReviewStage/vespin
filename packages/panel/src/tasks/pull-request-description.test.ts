// @vitest-environment jsdom

import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import {
  type AgentOverviewPullRequest,
  MERGE_STATE,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import { PULL_REQUEST_WRITE_OUTCOME } from "@repo/features/pull-request-write-wire";
import { Effect } from "effect";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { SideBundles } from "../bundle-loader.js";
import { descriptionEditor } from "../description-editor/index.js";
import { settledWrites, settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { landedBundles, onSideBundles } from "../testing/side-bundles.js";
import { PullRequestDescription } from "./pull-request-description.js";
import { type PullRequestSource, PullRequestSourceProvider } from "./pull-request-source.js";
import { WindowAccountContext } from "./window-account.js";

const ADA = "user-ada";

const GRACE = "user-grace";

const SAVED_WORDS = "What the pull request says.";

const UNSAVED_WORDS = "What Ada typed.";

const PULL_REQUEST: AgentOverviewPullRequest = {
  number: 128,
  title: "Relay",
  url: "https://github.com/daniel/relay/pull/128",
  state: PULL_REQUEST_STATE.OPEN,
  body: SAVED_WORDS,
  html: "",
  canEditDescription: true,
  base: "main",
  head: "relay",
  createdAt: 0,
  mergedAt: null,
  merge: MERGE_STATE.CLEAN,
  requested: [],
};

type WriteAnswer = Awaited<ReturnType<PullRequestSource["write"]>>;

const roots: Root[] = [];

let type: ((words: string) => void) | undefined;

let bundles: SideBundles;

beforeEach(async () => {
  bundles = await Effect.runPromise(
    landedBundles({
      descriptionEditor: () =>
        Promise.resolve({
          ...descriptionEditor,
          mount: (host, props) => {
            type = props.onDraft;

            return descriptionEditor.mount(host, props);
          },
        }),
    }),
  );
});

afterEach(async () => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  await settle();
  document.body.replaceChildren();
  type = undefined;
});

async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  });
  await settleQueries();
}

async function openPullRequest(account: string, write: PullRequestSource["write"]) {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  const source: PullRequestSource = {
    pullRequest: { workspaceId: "workspace-1", repository: "daniel/relay", number: 128 },
    place: { taskId: null },
    published: undefined,
    generateChapters: () => Promise.resolve({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    write,
  };

  const signIn = (as: string) =>
    act(() =>
      root.render(
        withQueryClient(
          onSideBundles(
            bundles,
            createElement(
              WindowAccountContext,
              { value: as },
              createElement(
                PullRequestSourceProvider,
                { value: source },
                createElement(PullRequestDescription, {
                  pullRequest: PULL_REQUEST,
                  body: SAVED_WORDS,
                  drawn: SAVED_WORDS,
                  drawRaw: () => null,
                  onRead: () => undefined,
                }),
              ),
            ),
          ),
        ),
      ),
    );

  signIn(account);
  await settle();

  return {
    container,
    signIn,
    editing: () => container.querySelector('[aria-label="Editing the description"]') !== null,
    leave: () => {
      act(() => root.unmount());
      roots.splice(roots.indexOf(root), 1);
    },
  };
}

test.each([
  { name: "before", failsAfterSwitch: false },
  { name: "after", failsAfterSwitch: true },
])(
  "words whose save fails $name the account changes open for their writer alone",
  async ({ failsAfterSwitch }) => {
    const answer = Promise.withResolvers<WriteAnswer>();
    const unanswered: WriteAnswer = { failure: AGENT_CALL_FAILURE.UNANSWERED };
    const done = () => Promise.resolve<WriteAnswer>({ outcome: PULL_REQUEST_WRITE_OUTCOME.DONE });

    const ada = await openPullRequest(ADA, () => answer.promise);
    act(() => {
      ada.container
        .querySelector('[role="group"]')
        ?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    await settle();
    expect(ada.editing()).toBe(true);
    act(() => type?.(UNSAVED_WORDS));

    if (failsAfterSwitch) ada.signIn(GRACE);
    ada.leave();

    if (!failsAfterSwitch) {
      answer.resolve(unanswered);
      await settledWrites();
      await settle();
    }

    const early = await openPullRequest(GRACE, done);
    expect(early.editing()).toBe(false);
    early.leave();

    answer.resolve(unanswered);
    await settledWrites();
    await settle();

    const grace = await openPullRequest(GRACE, done);
    expect(grace.editing()).toBe(false);
    expect(grace.container.textContent).not.toContain(UNSAVED_WORDS);
    grace.leave();

    const back = await openPullRequest(ADA, done);
    expect(back.editing()).toBe(true);
    expect(back.container.textContent).toContain(UNSAVED_WORDS);
  },
);
