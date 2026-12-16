import { loadingWords, readFailedWords } from "./words.js";
import { WORKSPACE_RULE_BOUNDS } from "./workspace-rule-wire.js";

export const RULES_PAGE_WORDS = {
  READING: loadingWords("the workspace's rules"),
  FAILED: readFailedWords("the workspace's rules"),
  TITLE: "Rules",
  CAPTION: "Every agent and Manager follows these.",
  EMPTY: "No rules yet. Add one, and every agent and Manager follows it on every turn.",
  ADD: "Add rule",
  FULL: `A workspace holds at most ${WORKSPACE_RULE_BOUNDS.MAX_PINNED} rules. Delete or merge one to make room.`,
} as const;

export const RULES_METER_FROM = 20;

export function rulesMeterWords(pinned: number): string {
  return `${pinned} of ${WORKSPACE_RULE_BOUNDS.MAX_PINNED}`;
}

export const RULE_ACT = {
  EDIT: "Edit",
  COPY: "Copy text",
  DELETE: "Delete",
  PIN: "Pin rule",
  PINNING: "Pinning",
  EDIT_THEN_PIN: "Edit, then pin",
  DISMISS: "Dismiss",
} as const;

export const RULE_LINE_WORDS = {
  ADDED: "Added",
  EDITED: "Edited",
  PROPOSED: "Proposed",
  BY: "by",
  FROM: "from",
} as const;

export const RULE_EDITOR_WORDS = {
  ADD: "New rule",
  EDIT: "Edit rule",
  EDIT_THEN_PIN: "Edit, then pin",
  PLACEHOLDER: "A rule every agent and Manager follows on every turn",
  SAVE: "Save",
  PIN: "Pin rule",
} as const;

export const RULE_COPIED = "Rule copied";

export const RULE_SAME_WORDS = "Another rule already says that.";

export const DELETE_RULE_QUESTION = {
  title: "Delete this rule?",
  body: "Agents and Managers stop following it from their next turn.",
  verb: "Delete rule",
  running: "Deleting",
} as const;

export const DISMISS_RULE_QUESTION = {
  title: "Dismiss this proposal?",
  body: "The proposed rule goes, and no agent or Manager follows it.",
  verb: "Dismiss",
  running: "Dismissing",
} as const;
