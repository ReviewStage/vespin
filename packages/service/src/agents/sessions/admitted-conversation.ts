import type { ConversationTarget } from "@repo/database/models/writer";

export interface AdmittedConversation {
  readonly caller: string;
  readonly target: ConversationTarget;
  readonly runtimeSessionId: string | undefined;
  readonly timeZone: string | undefined;
}
