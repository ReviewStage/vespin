/**
 * use-inbox-widget.ts -- the Inbox widget kept current while the app runs: its snapshot written at the next idle moment after the chosen workspace's Inbox moves, and removed on a sign-out.
 *
 * What goes into the snapshot is the package's (`@repo/features/inbox-widget-model`):
 * how many threads wait on the member in the workspace chosen in Settings,
 * as the Inbox tab's badge counts them, and the newest three. It is written
 * only once the Inbox holds rows to draw, kept or live, its kept rows are
 * read from disk (`useInboxStanding`), the tasks they stand on are drawn,
 * and the workspaces are read, so a
 * launch still reading never shows the widget an empty Inbox, and only
 * where it changed. Note that a move only hands the Inbox on here: the
 * snapshot is built, compared, written, and drawn again at the next idle
 * moment (`keepInboxWidgetSoon`), so none of it holds the commit of a move,
 * which a profile of a busy account found costing 70 to 100 ms of every
 * Inbox change. A sign-out removes it, so no thread of the account's stays
 * on the Home Screen or the Lock Screen.
 */

import { INBOX_FEED, selectInboxFeed, selectInboxReader } from "@repo/host/app-state-reads";
import { standingHolds } from "@repo/host/held-read";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { appStateQuery } from "../host/app-state-query.js";
import { useInboxStanding } from "../inbox/inbox-standing.js";
import { useChosenInbox } from "../inbox/use-inbox.js";
import { forgetInboxWidget, keepInboxWidgetNow, keepInboxWidgetSoon } from "./inbox-widget-file.js";

/** The Inbox widget's snapshot written while an account is signed in, and removed once it signs out. */
export function useInboxWidget(signedIn: boolean): void {
  const { groups, chosen, workspaces, read } = useChosenInbox();
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const standing = useInboxStanding(read);

  const { data: feed = INBOX_FEED.READING } = useQuery({
    ...appStateQuery,
    select: selectInboxFeed,
  });

  // Note that the snapshot waits on the Inbox's own rows read from disk, which the host tells kept before they load, and on the holders its threads are grouped under (`selectInboxFeed`), which a launch still reads, since a snapshot written before either would show the widget none waiting over a good one.
  const holds = feed === INBOX_FEED.ANSWERED && standingHolds(standing);

  useEffect(() => {
    if (!signedIn || chosen === undefined || !holds) return;

    keepInboxWidgetSoon({ workspace: chosen.name, workspaces, groups, readerId });
  }, [signedIn, chosen, workspaces, groups, readerId, holds]);
  // Note that a move still waiting is kept as the app leaves the foreground, so a suspend before the idle moment never leaves the widget an older Inbox.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") keepInboxWidgetNow();
    });

    return () => subscription.remove();
  }, []);
  // Whether an account was signed in at the last render, so a sign-out is told from a launch still reading the account.
  const wasSignedIn = useRef(false);
  useEffect(() => {
    if (wasSignedIn.current && !signedIn) forgetInboxWidget();

    wasSignedIn.current = signedIn;
  }, [signedIn]);
}
