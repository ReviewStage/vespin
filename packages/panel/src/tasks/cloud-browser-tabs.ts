import {
  type AgentBrowserTab,
  type BrowserTabsPlace,
  browserTabsPlaceId,
} from "@repo/features/agent-browser-tab-wire";
import { heldValue } from "@repo/host/held-read";
import { browserTabsQuery, useRead } from "@repo/host/react";
import { Store, useSelector } from "@tanstack/react-store";
import { Duration } from "effect";
import { useEffect } from "react";
import { useWindowAccount } from "./window-account.js";

export const CLOUD_BROWSER_AGENT_RECENT = Duration.seconds(15);

const NO_TABS: readonly AgentBrowserTab[] = [];

export interface CloudBrowserDraft {
  readonly id: string;
  readonly agentId: string;
}

const NO_DRAFTS: readonly CloudBrowserDraft[] = [];

export interface CloudDesktop {
  readonly id: string;
  readonly agentId: string;
}

const NO_DESKTOPS: readonly CloudDesktop[] = [];

interface AccountTabs {
  readonly opened: ReadonlyMap<string, readonly AgentBrowserTab[]>;
  readonly drafts: ReadonlyMap<string, readonly CloudBrowserDraft[]>;
  readonly desktops: ReadonlyMap<string, readonly CloudDesktop[]>;
}

const NOTHING_HERE: AccountTabs = { opened: new Map(), drafts: new Map(), desktops: new Map() };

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

export function openCloudDesktop(
  account: string | undefined,
  place: BrowserTabsPlace,
  agentId: string,
): CloudDesktop {
  const key = browserTabsPlaceId(place);
  const standing = ownedOf(held.state, account).desktops.get(key) ?? NO_DESKTOPS;
  const open = standing.find((each) => each.agentId === agentId);

  if (open !== undefined) return open;
  const desktop = { id: crypto.randomUUID(), agentId };
  changeOwned(account, (owned) => ({
    ...owned,
    desktops: new Map(owned.desktops).set(key, [...standing, desktop]),
  }));

  return desktop;
}

export function closeCloudDesktop(
  account: string | undefined,
  place: BrowserTabsPlace,
  desktopId: string,
): void {
  const key = browserTabsPlaceId(place);
  const standing = ownedOf(held.state, account).desktops.get(key) ?? NO_DESKTOPS;

  if (!standing.some((each) => each.id === desktopId)) return;
  changeOwned(account, (owned) => ({
    ...owned,
    desktops: new Map(owned.desktops).set(
      key,
      standing.filter((each) => each.id !== desktopId),
    ),
  }));
}

export function useCloudDesktops(
  place: BrowserTabsPlace | undefined,
  listing: boolean,
): readonly CloudDesktop[] {
  const account = useWindowAccount();
  const key = place === undefined ? undefined : browserTabsPlaceId(place);

  const read = useSelector(held, (all) =>
    key === undefined ? NO_DESKTOPS : (ownedOf(all, account).desktops.get(key) ?? NO_DESKTOPS),
  );

  return listing ? read : NO_DESKTOPS;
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
  const listed = heldValue(useRead(browserTabsQuery(listing ? place : undefined)));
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
