import { INBOX_FEED, selectInboxFeed } from "@repo/host/app-state-reads";
import { useMinute } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { appStateQuery } from "../host/app-state-query.js";
import { useChosenInbox } from "../inbox/inbox-groups.js";
import { useInboxNeedsYou } from "../inbox/use-inbox-feed.js";
import { forgetInboxWidget, keepInboxWidgetNow, keepInboxWidgetSoon } from "./inbox-widget-file.js";

export function useInboxWidget(signedIn: boolean): void {
  const { chosen, workspaces } = useChosenInbox();
  const { entries, landed } = useInboxNeedsYou();

  const { data: feed = INBOX_FEED.READING } = useQuery({
    ...appStateQuery,
    select: selectInboxFeed,
  });

  const holds = feed === INBOX_FEED.ANSWERED && landed;
  const minute = useMinute();

  useEffect(() => {
    if (!signedIn || chosen === undefined || !holds) return;

    keepInboxWidgetSoon({ workspace: chosen.name, workspaceId: chosen.id, workspaces, entries });
  }, [signedIn, chosen, workspaces, entries, holds, minute]);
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
