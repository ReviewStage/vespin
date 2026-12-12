import { LINK_PLATFORM, type LinkPlatform } from "@repo/features/link-open";

export function linkPlatformOf(userAgent: string, maxTouchPoints: number): LinkPlatform {
  if (/\b(?:iPhone|iPad|iPod)\b/u.test(userAgent)) return LINK_PLATFORM.IOS;

  if (/\bMacintosh\b/u.test(userAgent)) {
    return maxTouchPoints > 1 ? LINK_PLATFORM.IOS : LINK_PLATFORM.MAC;
  }

  return LINK_PLATFORM.OTHER;
}

export function browserLinkPlatform(): LinkPlatform {
  return linkPlatformOf(navigator.userAgent, navigator.maxTouchPoints);
}
