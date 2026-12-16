import {
  PRODUCT_HEADING_FROM,
  PRODUCT_SURFACE_EVENT,
  type ProductHeadingFrom,
  type ProductOpenMilliseconds,
  productOpenMilliseconds,
} from "@repo/features/analytics";
import { useFocusEffect } from "expo-router";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { useHostCount } from "../host/host-provider.js";
import { INSTALLED_BUILD_NUMBER } from "../installed-build.js";

const BUILD_NUMBER = INSTALLED_BUILD_NUMBER;

export interface PullRequestPartsDrawn {
  readonly pullRequest: boolean;
  readonly checks: boolean;
  readonly conversation: boolean;
}

interface FirstDraws {
  pullRequest?: number;
  checks?: number;
  conversation?: number;
}

function rungOf(at: number | undefined): ProductOpenMilliseconds | undefined {
  return at === undefined ? undefined : productOpenMilliseconds(at);
}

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

  useFocusEffect(useCallback(() => () => countOnce.current(), []));
  useLayoutEffect(() => () => countOnce.current(), []);
}
