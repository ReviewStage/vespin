import { type LinkPlatform, linkPlatformOf } from "@repo/features/link-open";

export function browserLinkPlatform(): LinkPlatform {
  return linkPlatformOf(navigator.userAgent, navigator.maxTouchPoints);
}
