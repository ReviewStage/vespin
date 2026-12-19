import { VM_FOLDER_REFUSAL, type VmFolderRefused } from "@repo/features/agent-view";

export function vmFolderRefusedOf(said: string): VmFolderRefused {
  const [reason, volume] = said.trim().split(/\s+/u);

  if (reason === VM_FOLDER_REFUSAL.MISSING) return { reason };

  if (reason === VM_FOLDER_REFUSAL.VOLUME && volume !== undefined) return { reason, volume };

  return { reason: VM_FOLDER_REFUSAL.UNREADABLE };
}
