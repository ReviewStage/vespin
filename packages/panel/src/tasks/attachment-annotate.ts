import type { AgentAttachment } from "@repo/features/agent-wire";
import { createContext, useContext } from "react";

export type AttachmentAnnotateSend = (attachment: AgentAttachment, note: string) => void;

const AttachmentAnnotateContext = createContext<AttachmentAnnotateSend | undefined>(undefined);

export const AttachmentAnnotateProvider = AttachmentAnnotateContext.Provider;

export function useAttachmentAnnotate(): AttachmentAnnotateSend | undefined {
  return useContext(AttachmentAnnotateContext);
}
