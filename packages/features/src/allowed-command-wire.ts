export {
  ALLOWED_COMMAND_QUERY,
  type AllowedCommand,
  type AllowedCommandsAnswer,
  allowedCommandAddRequestSchema,
  allowedCommandEditRequestSchema,
  allowedCommandsAnswerSchema,
} from "@repo/wire/account";

export const ALLOWED_COMMAND_BOUNDS = {
  MAX_COMMANDS: 200,
} as const;
