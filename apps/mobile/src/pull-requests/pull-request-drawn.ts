// pull-request-drawn.ts -- counts how long a pull request's page took from its first render to draw each of its three parts, once an open, as `pull_request:drawn`, with whether its heading drew at once from the task list's line.

import {
  PRODUCT_HEADING_FROM,
  PRODUCT_SURFACE_EVENT,
  type ProductHeadingFrom,
  type ProductOpenMilliseconds,
  productOpenMilliseconds,
} from "@repo/features/analytics";
import Constants from "expo-constants";
import { useFocusEffect } from "expo-router";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { useHostCount } from "../host/host-provider.js";

/** The build number this build was released as (`CFBundleVersion`), which an open is read beside; none where the build names none. */
const BUILD_NUMBER = Constants.expoConfig?.ios?.buildNumber;

/** Which of the page's three parts have drawn, each by whether its read has landed on the page. */
export interface PullRequestPartsDrawn {
  readonly pullRequest: boolean;
  readonly checks: boolean;
  readonly conversation: boolean;
}

/** When each part first drew, in milliseconds from the page's first render; none until it has. */
interface FirstDraws {
  pullRequest?: number;
  checks?: number;
  conversation?: number;
}

/** A part's first draw on its rung, left off where it never drew. */
function rungOf(at: number | undefined): ProductOpenMilliseconds | undefined {
  return at === undefined ? undefined : productOpenMilliseconds(at);
}

/**
 * Counts, once an open, how long from this page's first render each of its
 * parts took to first draw, as each commit that first draws it lands, each
 * on a rung of `productOpenMilliseconds`, and whether its heading drew at
 * once from the task list's line (`headingFromRow` as the page first
 * rendered) or waited on its own read, as `pull_request:drawn`: never which
 * pull request or what it holds. It counts once all three have drawn, or as
 * the page goes or a page is pushed over it with those that had, a part
 * that never drew left off, since one landing behind a page in front drew
 * for nobody; and nothing where the app is not in front as it counts, since its times would
 * hold a wait nobody sat through.
 */
export function usePullRequestDrawnCount(
  drawn: PullRequestPartsDrawn,
  headingFromRow: boolean,
): void {
  const count = useHostCount();
  const [renderedAt] = useState(() => performance.now());

  const [headingFrom] = useState<ProductHeadingFrom>(
    headingFromRow ? PRODUCT_HEADING_FROM.ROW : PRODUCT_HEADING_FROM.READ,
  );

  const firstDraws = useRef<FirstDraws>({});
  const counted = useRef(false);

  // Note that the count is a ref's, read by the commit that finishes it and by the page's going, so whichever comes first counts it and the other finds it done.
  const countOnce = useRef(() => {
    if (counted.current) return;
    counted.current = true;

    if (AppState.currentState !== "active") return;
    const at = firstDraws.current;
    const pullRequestMs = rungOf(at.pullRequest);
    const checksMs = rungOf(at.checks);
    const conversationMs = rungOf(at.conversation);

    count(PRODUCT_SURFACE_EVENT.PULL_REQUEST_DRAWN, {
      heading_from: headingFrom,
      ...(pullRequestMs === undefined ? undefined : { pull_request_ms: pullRequestMs }),
      ...(checksMs === undefined ? undefined : { checks_ms: checksMs }),
      ...(conversationMs === undefined ? undefined : { conversation_ms: conversationMs }),
      ...(BUILD_NUMBER === undefined ? undefined : { app_build: BUILD_NUMBER }),
    });
  });

  const { pullRequest, checks, conversation } = drawn;

  useLayoutEffect(() => {
    if (counted.current) return;
    const now = performance.now() - renderedAt;
    const at = firstDraws.current;

    if (pullRequest && at.pullRequest === undefined) at.pullRequest = now;

    if (checks && at.checks === undefined) at.checks = now;

    if (conversation && at.conversation === undefined) at.conversation = now;

    if (at.pullRequest !== undefined && at.checks !== undefined && at.conversation !== undefined) {
      countOnce.current();
    }
  }, [pullRequest, checks, conversation, renderedAt]);

  // Note that a page pushed over this one leaves it mounted, its reads still landing (`COVERED_SCREENS_REST` in `tab-stack.tsx`), so its losing focus counts it as its going does.
  useFocusEffect(useCallback(() => () => countOnce.current(), []));
  useLayoutEffect(() => () => countOnce.current(), []);
}
