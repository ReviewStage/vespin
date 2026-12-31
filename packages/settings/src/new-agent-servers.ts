import { disabledServersSchema } from "@repo/features/agent-wire";
import { Schema } from "effect";

export const newAgentServersOffJson = Schema.fromJsonString(disabledServersSchema);
