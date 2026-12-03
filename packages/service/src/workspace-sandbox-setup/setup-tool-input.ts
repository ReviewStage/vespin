import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  WORKSPACE_SANDBOX_SETUP_BOUNDS,
  type WorkspaceRunActionEdit,
  workspaceRunActionEditRequestSchema,
} from "@repo/features/workspace-sandbox-setup-wire";
import { describeWire } from "@repo/wire/effect";
import { Schema } from "effect";

const RUN_ACTION_FIELDS = workspaceRunActionEditRequestSchema.fields;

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

export const RUN_ACTION_EDIT_INPUT = describeWire(
  RunActionEditSchema,
  "The edit, by its operation, with only the fields it takes: add (label, command, and " +
    "optionally icon, isDefault, and position); change (actionId, and any of label, command, " +
    "icon, isDefault, and position, each left out unchanged); or remove (actionId).",
);

export const RUN_ACTIONS_FULL =
  `Not saved: a repository keeps at most ${WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_RUN_ACTIONS} ` +
  "run actions, so remove one before adding another.";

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
