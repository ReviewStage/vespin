import {
  type AgentBrowserTab,
  type BrowserTabsPlace,
  browserTabsPlaceId,
} from "@repo/features/agent-browser-tab-wire";
import { useQuery } from "@tanstack/react-query";
import { Store, useSelector } from "@tanstack/react-store";
import { Duration } from "effect";
import { useEffect } from "react";
import { browserTabsQuery } from "../live-reads.js";
import { useWindowAccount } from "./window-account.js";

export const CLOUD_BROWSER_AGENT_RECENT = Duration.seconds(15);

const NO_TABS: readonly AgentBrowserTab[] = [];

export interface CloudBrowserDraft {
  readonly id: string;
  readonly agentId: string;
}

const NO_DRAFTS: readonly CloudBrowserDraft[] = [];

interface AccountTabs {
  readonly opened: ReadonlyMap<string, readonly AgentBrowserTab[]>;
  readonly drafts: ReadonlyMap<string, readonly CloudBrowserDraft[]>;
}

const NOTHING_HERE: AccountTabs = { opened: new Map(), drafts: new Map() };

const held = new Store<ReadonlyMap<string | undefined, AccountTabs>>(new Map());

function ownedOf(
  all: ReadonlyMap<string | undefined, AccountTabs>,
  account: string | undefined,
): AccountTabs {
  return all.get(account) ?? NOTHING_HERE;
}

function changeOwned(
  account: string | undefined,
  change: (owned: AccountTabs) => AccountTabs,
): void {
  held.setState((all) => new Map(all).set(account, change(ownedOf(all, account))));
}

export function noteOpenedCloudTab(
  account: string | undefined,
  place: BrowserTabsPlace,
  tab: AgentBrowserTab,
): void {
  const key = browserTabsPlaceId(place);
  changeOwned(account, (owned) => {
    const standing = (owned.opened.get(key) ?? NO_TABS).filter((each) => each.id !== tab.id);

    return { ...owned, opened: new Map(owned.opened).set(key, [...standing, tab]) };
  });
}

export function startCloudDraft(
  account: string | undefined,
  place: BrowserTabsPlace,
  agentId: string,
): CloudBrowserDraft {
  const key = browserTabsPlaceId(place);
  const draft = { id: crypto.randomUUID(), agentId };
  changeOwned(account, (owned) => ({
    ...owned,
    drafts: new Map(owned.drafts).set(key, [...(owned.drafts.get(key) ?? NO_DRAFTS), draft]),
  }));

  return draft;
}

export function discardCloudDraft(
  account: string | undefined,
  place: BrowserTabsPlace,
  draftId: string,
): void {
  const key = browserTabsPlaceId(place);
  const drafts = ownedOf(held.state, account).drafts.get(key) ?? NO_DRAFTS;

  if (!drafts.some((each) => each.id === draftId)) return;
  changeOwned(account, (owned) => ({
    ...owned,
    drafts: new Map(owned.drafts).set(
      key,
      drafts.filter((each) => each.id !== draftId),
    ),
  }));
}

export function useCloudBrowserDrafts(
  place: BrowserTabsPlace | undefined,
  listing: boolean,
): readonly CloudBrowserDraft[] {
  const account = useWindowAccount();
  const key = place === undefined ? undefined : browserTabsPlaceId(place);

  const read = useSelector(held, (all) =>
    key === undefined ? NO_DRAFTS : (ownedOf(all, account).drafts.get(key) ?? NO_DRAFTS),
  );

  return listing ? read : NO_DRAFTS;
}

function withOpened(
  listed: readonly AgentBrowserTab[],
  mine: readonly AgentBrowserTab[],
): readonly AgentBrowserTab[] {
  const pending = mine.filter((tab) => !listed.some((each) => each.id === tab.id));

  return pending.length === 0 ? listed : [...listed, ...pending];
}

export function useCloudBrowserTabs(
  place: BrowserTabsPlace | undefined,
  listing: boolean,
): readonly AgentBrowserTab[] | undefined {
  const listed = useQuery(browserTabsQuery(listing ? place : undefined)).data;
  const account = useWindowAccount();
  const key = place === undefined ? undefined : browserTabsPlaceId(place);

  const mine = useSelector(held, (all) =>
    key === undefined ? NO_TABS : (ownedOf(all, account).opened.get(key) ?? NO_TABS),
  );

  useEffect(() => {
    if (key === undefined || listed === undefined || mine.length === 0) return;
    const left = mine.filter((tab) => !listed.some((each) => each.id === tab.id));

    if (left.length < mine.length) {
      changeOwned(account, (owned) => ({ ...owned, opened: new Map(owned.opened).set(key, left) }));
    }
  }, [account, key, listed, mine]);

  if (!listing) return NO_TABS;

  if (listed === undefined) return mine.length === 0 ? undefined : mine;

  return withOpened(listed, mine);
}
