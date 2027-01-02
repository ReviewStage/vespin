// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_CALL_FAILURE, type ManagerChatEditAnswerView } from "@repo/features/agent-view";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { onTestFinished, test } from "vitest";
import { DRAFT_PLACE, EMPTY_DRAFT, useDraft } from "../composer-drafts.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { settle, withQueryClient } from "../testing/copy-feedback.js";
import { type ChatEdit, useChatEdit } from "./manager-chat-edit.js";

const AGENT = "agent-1";

const BOX = { agentId: AGENT, skills: undefined };

const MESSAGE = "message-1";

test("an edit that never reached the service is kept as the message's draft, and one that saved leaves none", async () => {
  onTestFinished(fakeAppPlatform(QUIET_PANEL));
  let edit: ChatEdit | undefined;
  let kept = EMPTY_DRAFT;

  function Probe(): null {
    edit = useChatEdit(BOX);
    kept = useDraft({ kind: DRAFT_PLACE.EDIT, agentId: AGENT, messageId: MESSAGE }).draft;

    return null;
  }

  const root = createRoot(document.createElement("div"));
  onTestFinished(() => act(() => root.unmount()));
  await act(async () => root.render(withQueryClient(createElement(Probe))));

  const saved = async (answer: ManagerChatEditAnswerView) => {
    fakeActPort({ [ACT_KIND.AGENTS_CHAT_EDIT]: () => Promise.resolve(answer) });
    await act(async () => edit?.onSave(MESSAGE, "Ship it today", "Ship it"));
    await settle();

    return kept.text;
  };

  assert.equal(await saved({ changed: true }), "");
  assert.equal(await saved({ failure: AGENT_CALL_FAILURE.UNANSWERED }), "Ship it today");
});
