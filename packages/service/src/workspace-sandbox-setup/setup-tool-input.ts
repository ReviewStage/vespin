/**
 * setup-tool-input.ts -- what a tool that edits a repository's run actions takes and how its edit reads, shared by the member MCP server's `edit_run_action` and a cloud agent's.
 *
 * Both tools take one edit of one action, an add, a change, or a remove,
 * as a union under `edit`, and hand it to the one operation Settings'
 * own procedure runs (`workspace-sandbox-setup.ts`'s `editRunAction`), so
 * the schema a model is shown is declared once here and each tool names
 * only what stands around it: the workspace and the repository a member's
 * names, and none for an agent, which edits its own repository's.
 */

import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  WORKSPACE_SANDBOX_SETUP_BOUNDS,
  type WorkspaceRunActionEdit,
  workspaceRunActionEditRequestSchema,
} from "@repo/features/workspace-sandbox-setup-wire";
import { describeWire } from "@repo/wire/effect";
import { Schema } from "effect";

const RUN_ACTION_FIELDS = workspaceRunActionEditRequestSchema.fields;

/** What an edit of a run action does, which names the fields it takes. */
const RUN_ACTION_OPERATION = {
  ADD: "add",
  CHANGE: "change",
  REMOVE: "remove",
} as const;

const RUN_ACTION_ID_INPUT = describeWire(
  RUN_ACTION_FIELDS.actionId.schema,
  `The action, by the id ${AGENT_TOOL.READ_SANDBOX_SETUP} answered.`,
);

const RUN_ACTION_LABEL_WORDS = "What the Run menu and the action's Terminal tab call it.";

const RUN_ACTION_COMMAND_WORDS =
  "The bash it runs from the repository's checkout, with the workspace's environment " +
  "variables, such as pnpm dev.";

/** The fields an add sets and a change may change; each left out is the menu's own on an add and unchanged on a change. */
const RUN_ACTION_SETTINGS = {
  icon: Schema.optionalKey(
    describeWire(
      RUN_ACTION_FIELDS.icon.schema,
      "The icon it wears in the Run menu, one emoji or one Lucide icon by its kebab-case name " +
        "in a color or none, such as rocket; null for the menu's own.",
    ),
  ),
  isDefault: Schema.optionalKey(
    describeWire(
      RUN_ACTION_FIELDS.isDefault.schema,
      "true to make it the repository's default, which the Run button runs, so no other " +
        "action is; false to make it no longer the default.",
    ),
  ),
  position: Schema.optionalKey(
    describeWire(
      RUN_ACTION_FIELDS.position.schema,
      "Its place in the list after the edit, from 0, a place past the end being the last; an " +
        "added action goes last and a changed one stays where it stood where left out.",
    ),
  ),
};

/** One edit, by its operation, with only the fields that operation takes. */
const RunActionEditSchema = Schema.Union([
  Schema.Struct({
    operation: Schema.Literal(RUN_ACTION_OPERATION.ADD),
    label: describeWire(RUN_ACTION_FIELDS.label.schema, RUN_ACTION_LABEL_WORDS),
    command: describeWire(RUN_ACTION_FIELDS.command.schema, RUN_ACTION_COMMAND_WORDS),
    ...RUN_ACTION_SETTINGS,
  }),
  Schema.Struct({
    operation: Schema.Literal(RUN_ACTION_OPERATION.CHANGE),
    actionId: RUN_ACTION_ID_INPUT,
    label: Schema.optionalKey(describeWire(RUN_ACTION_FIELDS.label.schema, RUN_ACTION_LABEL_WORDS)),
    command: Schema.optionalKey(
      describeWire(RUN_ACTION_FIELDS.command.schema, RUN_ACTION_COMMAND_WORDS),
    ),
    ...RUN_ACTION_SETTINGS,
  }),
  Schema.Struct({
    operation: Schema.Literal(RUN_ACTION_OPERATION.REMOVE),
    actionId: RUN_ACTION_ID_INPUT,
  }),
]);

/** The edit as a tool takes it, under `edit`, its operation naming the fields it takes. */
export const RUN_ACTION_EDIT_INPUT = describeWire(
  RunActionEditSchema,
  "The edit, by its operation, with only the fields it takes: add (label, command, and " +
    "optionally icon, isDefault, and position); change (actionId, and any of label, command, " +
    "icon, isDefault, and position, each left out unchanged); or remove (actionId).",
);

/** Why an add saved nothing: the repository holds as many actions as it may. */
export const RUN_ACTIONS_FULL =
  `Not saved: a repository keeps at most ${WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_RUN_ACTIONS} ` +
  "run actions, so remove one before adding another.";

/** An edit as the hosted operation reads it: a remove its flag, a change and an add their fields. */
export function runActionEdit(
  edit: typeof RunActionEditSchema.Type,
): Omit<WorkspaceRunActionEdit, "workspaceId" | "repository"> {
  switch (edit.operation) {
    case RUN_ACTION_OPERATION.REMOVE:
      return { actionId: edit.actionId, remove: true };
    case RUN_ACTION_OPERATION.CHANGE:
    case RUN_ACTION_OPERATION.ADD: {
      const { operation: _operation, ...fields } = edit;

      return fields;
    }
  }
}
