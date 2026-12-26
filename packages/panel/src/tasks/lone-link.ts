import { LINK_DESTINATION, pullRequestAddressOf, readLink } from "@repo/features/link-grammar";
import { parsedUrl } from "@repo/features/parsed-url";

export const LONE_LINK = {
  PULL_REQUEST: "pull-request",
  PAGE: "page",
} as const;

const MAX_LINK_CHARS = 2_000;

export type LoneLink =
  | {
      readonly kind: typeof LONE_LINK.PULL_REQUEST;
      readonly repository: string;
      readonly number: number;
    }
  | {
      readonly kind: typeof LONE_LINK.PAGE;
      readonly taskId: string;
      readonly pageId: string;
    }
  | {
      readonly kind: typeof LONE_LINK.PAGE;
      readonly agentId: string;
      readonly pageId: string;
    };

export function loneLinkOf(target: string): LoneLink | undefined {
  const url = target.length > MAX_LINK_CHARS ? undefined : parsedUrl(target);

  if (url === undefined) return undefined;
  const pullRequest = pullRequestAddressOf(target);

  if (pullRequest !== undefined) return { kind: LONE_LINK.PULL_REQUEST, ...pullRequest };
  const place = readLink(target)?.place;

  if (place?.kind === LINK_DESTINATION.PAGE) {
    return { ...place, kind: LONE_LINK.PAGE };
  }

  return undefined;
}
