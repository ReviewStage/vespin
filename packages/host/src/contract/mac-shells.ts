import {
  terminalAgentParamsSchema,
  terminalAttachParamsSchema,
  terminalShellParamsSchema,
} from "@repo/features/terminal-acts";
import { WORKSPACE_SANDBOX_SETUP_BOUNDS } from "@repo/features/workspace-sandbox-setup-wire";
import { githubRepositoryFullNameSchema } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { actProcedure, exactInput } from "./base.js";
import { MAC_SHELL_ACT_KIND } from "./kinds.js";

const FOLDER_MAX_CHARS = 1024;

const macShellOpenParamsSchema = EffectSchema.Struct({
  agentId: terminalShellParamsSchema.fields.agentId,
  folder: EffectSchema.String.check(
    EffectSchema.isPattern(/^\//u),
    EffectSchema.isMaxLength(FOLDER_MAX_CHARS),
  ),
  cols: terminalAttachParamsSchema.fields.cols,
  rows: terminalAttachParamsSchema.fields.rows,
});

const macShellMirrorSchema = EffectSchema.Struct({ folder: EffectSchema.String });

const macShellOpenedSchema = EffectSchema.Struct({
  terminalId: terminalShellParamsSchema.fields.terminalId,
});

const macRunActionParamsSchema = EffectSchema.Struct({
  agentId: terminalShellParamsSchema.fields.agentId,
  actionId: terminalShellParamsSchema.fields.agentId,
  repository: EffectSchema.optionalKey(githubRepositoryFullNameSchema),
  own: EffectSchema.optionalKey(EffectSchema.Boolean),
  title: EffectSchema.String.check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_RUN_ACTION_LABEL_CHARS),
  ),
  command: EffectSchema.String.check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_RUN_ACTION_COMMAND_CHARS),
  ),
});

const macRunActionNamedSchema = EffectSchema.Struct({
  agentId: terminalShellParamsSchema.fields.agentId,
  actionId: terminalShellParamsSchema.fields.agentId,
});

const macRunActionShellSchema = EffectSchema.Struct({
  id: terminalShellParamsSchema.fields.terminalId,
  title: EffectSchema.String,
  runAction: EffectSchema.String,
  running: EffectSchema.Boolean,
  exited: EffectSchema.optionalKey(
    EffectSchema.Union([
      EffectSchema.Struct({ code: EffectSchema.Int }),
      EffectSchema.Struct({ signal: EffectSchema.Int }),
    ]),
  ),
});

export type MacRunActionShell = typeof macRunActionShellSchema.Type;

export const macShellActsContract = {
  [MAC_SHELL_ACT_KIND.MAC_SHELL_MIRROR]: actProcedure("Could not mirror this agent’s files.")
    .input(exactInput(terminalAgentParamsSchema))
    .output(macShellMirrorSchema),
  [MAC_SHELL_ACT_KIND.MAC_SHELL_OPEN]: actProcedure("Could not open a shell in that folder.")
    .input(exactInput(macShellOpenParamsSchema))
    .output(macShellOpenedSchema),
  [MAC_SHELL_ACT_KIND.MAC_SHELL_ATTACH]: actProcedure("Could not open that shell.")
    .input(exactInput(terminalAttachParamsSchema))
    .output(EffectSchema.Void),
  [MAC_SHELL_ACT_KIND.MAC_SHELL_CLOSE]: actProcedure("Could not close that shell.")
    .input(exactInput(terminalShellParamsSchema))
    .output(EffectSchema.Void),
  [MAC_SHELL_ACT_KIND.MAC_SHELL_RUN_ACTION]: actProcedure("Could not run that action on this Mac.")
    .input(exactInput(macRunActionParamsSchema))
    .output(EffectSchema.Struct({ terminal: macRunActionShellSchema })),
  [MAC_SHELL_ACT_KIND.MAC_SHELL_STOP_ACTION]: actProcedure(
    "Could not stop that action on this Mac.",
  )
    .input(exactInput(macRunActionNamedSchema))
    .output(EffectSchema.Void),
  [MAC_SHELL_ACT_KIND.MAC_SHELL_ACTIONS]: actProcedure("Could not read this agent’s run actions.")
    .input(exactInput(terminalAgentParamsSchema))
    .output(EffectSchema.Struct({ terminals: EffectSchema.Array(macRunActionShellSchema) })),
};
