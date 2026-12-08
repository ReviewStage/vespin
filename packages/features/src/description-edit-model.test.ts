import assert from "node:assert/strict";
import { test } from "vitest";
import {
  DOCUMENT_EDITOR_STATE,
  editorAnswered,
  editorKeptMine,
  editorOpened,
  editorSent,
  editorTyped,
  pendingSave,
} from "./description-edit-model.js";

test("an edit refused for a conflict keeps the member's words, to lay over the service's body", () => {
  const mine = "# Invites\n\nAdmins invite.\n\nInvites expire.";
  const theirs = "# Invites\n\nOnly admins invite.";
  const typed = editorTyped(editorOpened("# Invites\n\nAdmins invite."), mine);
  const request = pendingSave(typed);
  assert.ok(request !== undefined);

  const refused = editorAnswered(editorSent(typed, request), { conflict: { current: theirs } });
  const kept = editorKeptMine(refused);

  assert.equal(refused.state.kind, DOCUMENT_EDITOR_STATE.CONFLICT);
  assert.equal(refused.draft, mine);
  assert.equal(kept.draft, "# Invites\n\nOnly admins invite.\n\nInvites expire.");
  assert.equal(kept.base, theirs);
});
