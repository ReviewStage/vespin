import { INBOX_FEED, selectInboxFeed, selectInboxReader } from "@repo/host/app-state-reads";
import { standingHolds } from "@repo/host/held-read";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { appStateQuery } from "../host/app-state-query.js";
import { useChosenInbox } from "../inbox/inbox-groups.js";
import { useInboxStanding } from "../inbox/inbox-standing.js";
import { forgetInboxWidget, keepInboxWidgetNow, keepInboxWidgetSoon } from "./inbox-widget-file.js";

export function useInboxWidget(signedIn: boolean): void {
  const { groups, chosen, workspaces, read } = useChosenInbox();
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const standing = useInboxStanding(read);

  const { data: feed = INBOX_FEED.READING } = useQuery({
    ...appStateQuery,
    select: selectInboxFeed,
  });

  const holds = feed === INBOX_FEED.ANSWERED && standingHolds(standing);

  useEffect(() => {
    if (!signedIn || chosen === undefined || !holds) return;

    keepInboxWidgetSoon({ workspace: chosen.name, workspaces, groups, readerId });
  }, [signedIn, chosen, workspaces, groups, readerId, holds]);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") keepInboxWidgetNow();
    });

    return () => subscription.remove();
  }, []);
  const wasSignedIn = useRef(false);
  useEffect(() => {
    if (wasSignedIn.current && !signedIn) forgetInboxWidget();

    wasSignedIn.current = signedIn;
  }, [signedIn]);
}
