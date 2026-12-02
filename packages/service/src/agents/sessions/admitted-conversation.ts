import type { ConversationTarget } from "@repo/database/models/writer";
import type { Result } from "effect";

export interface AdmittedConversation {
  readonly caller: string;
  readonly target: ConversationTarget;
  readonly runtimeSessionId: string | undefined;
  readonly timeZone: string | undefined;
}

export const ADMISSION_REFUSAL = {
  NOT_OWNER: "Not run: this conversation belongs to another account.",
} as const;

type AdmissionRefusal = (typeof ADMISSION_REFUSAL)[keyof typeof ADMISSION_REFUSAL];

export type ConversationAdmission = Result.Result<AdmittedConversation, AdmissionRefusal>;
