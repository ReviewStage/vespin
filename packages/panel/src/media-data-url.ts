import { isAudioType, isVideoType } from "@repo/features/conversation-picture-wire";
import { dataUrlMediaType } from "@repo/ui";

export function isVideoDataUrl(dataUrl: string): boolean {
  return isVideoType(dataUrlMediaType(dataUrl));
}

export function isAudioDataUrl(dataUrl: string): boolean {
  return isAudioType(dataUrlMediaType(dataUrl));
}
