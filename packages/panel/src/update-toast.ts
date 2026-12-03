/**
 * update-toast.ts -- the toasts a release is said in: that one is downloaded and waits on its restart, with Restart, that the app was updated, once for each version, with the way to what changed, and that a web tab is older than the build now live, with Reload.
 *
 * A release downloaded in the background is news the developer should not
 * have to find in the sidebar's foot, so it is said in a toast that stands,
 * with Restart, until it is dismissed or the release no longer waits. The
 * sidebar's pill, which offers the same Restart, stands only while the toast
 * does not, as the way back to it.
 *
 * Main reports `UPDATED` on the first launch after an install, until its
 * first check overwrites it, which the Settings row words as where the
 * update came from. The toast says it where the developer is looking
 * instead, and offers What's new, the changelog Settings' Changelog row
 * opens. The version it last said is kept in the renderer's storage, so a
 * window drawn again while main still reports it says nothing twice.
 *
 * A web tab has no release to install: a newer build is live once the
 * origin serves it, and a reload is the whole update. The tab's root says
 * when (`apps/web/src/app/stale-build.ts`), and the toast is said here, in
 * the shape the desktop's ready toast takes, with Reload in Restart's place.
 */

import { PRODUCT_NAME } from "@repo/features/product-name";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { HOST_CAPABILITY } from "@repo/settings";
import { UPDATE_STATUS, type UpdateSnapshot } from "@repo/settings/update";
import { STATUS_TONE, UpdateIcon } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createStore, useSelector } from "@tanstack/react-store";
import { Option, Schema } from "effect";
import { useEffect } from "react";
import { pressMutation } from "./act-mutations.js";
import { readKeptOption, writeKept } from "./kept-storage.js";
import { showToast, useToast, useWithdrawToast, withdrawToast } from "./toast.js";
import { appStateQuery } from "./use-app-state.js";

/** The storage key the version last announced is kept under. */
const ANNOUNCED_KEY = "app.update-announced";

/** What the release-ready toast is about, by which it is withdrawn once the release is no longer waiting. */
const READY_SUBJECT = "update-ready";

/** What the reload toast is about, so a second reason to reload takes the place of the first rather than stacking beside it. */
const RELOAD_SUBJECT = "update-reload";

/** What the reload toast says under its words. */
const RELOAD_DETAIL = "Reload to update.";

/** One ask to reload, as the tab's root makes it: what the toast says, what its Reload does, and whom its going tells. */
interface ReloadAsk {
  readonly words: string;
  readonly reload: () => void;
  readonly gone: () => void;
}

/** Whether the window asks the reload whole, in a screen the toast would only repeat. */
let reloadAskedWhole = false;

/** The ask the reload toast says, while it stands. */
let standingReload: ReloadAsk | undefined;

/** The ask held back while the window asks the reload whole, said again once it no longer does. */
let heldReload: ReloadAsk | undefined;

/** Whether the ready toast stands, from its showing until it is gone however it went. */
const readyStanding = createStore(false);

/** The storage key the version whose ready toast was last dismissed is kept under. */
const DISMISSED_KEY = "app.update-ready-dismissed";

/** The version last announced, or none where there is none or storage refuses the read. */
function readAnnounced(): string | null {
  return Option.getOrNull(readKeptOption(ANNOUNCED_KEY, Schema.String));
}

/** Keeps the version announced; storage that refuses the write leaves it to be said again. */
function keepAnnounced(version: string): void {
  writeKept(ANNOUNCED_KEY, Schema.String, version);
}

/** The version whose ready toast was last dismissed, or none where there is none or storage refuses the read. */
function readDismissed(): string | null {
  return Option.getOrNull(readKeptOption(DISMISSED_KEY, Schema.String));
}

/** Keeps the version whose ready toast was dismissed; storage that refuses the write leaves it to be said again. */
function keepDismissed(version: string): void {
  writeKept(DISMISSED_KEY, Schema.String, version);
}

/**
 * The release downloaded and waiting on its restart, where this window may
 * install one; none in a fixture run, whose staged release
 * (`fixtureUpdate`) every capture would otherwise show under a toast.
 */
function selectReadyVersion(state: AppStateSnapshot): string | undefined {
  const { run, update } = state;

  if (run.fixtureMode === true || !run.capabilities.includes(HOST_CAPABILITY.UPDATES)) {
    return undefined;
  }

  if (!update.installSupported || update.status !== UPDATE_STATUS.READY) return undefined;

  return update.latestVersion;
}

/** Says `ask` in the reload toast, telling its `gone` once the toast goes, unless it went to be held back. */
function sayReload(ask: ReloadAsk): void {
  standingReload = ask;
  showToast({
    words: ask.words,
    detail: RELOAD_DETAIL,
    tone: STATUS_TONE.ATTENTION,
    glyph: UpdateIcon,
    replayUnmasked: true,
    subject: RELOAD_SUBJECT,
    persists: true,
    action: { label: "Reload", onPress: ask.reload, replayUnmasked: true },
    onGone: () => {
      if (standingReload === ask) standingReload = undefined;

      if (heldReload !== ask) ask.gone();
    },
  });
}

/**
 * Says, in a toast that stands until it is dismissed, that this web tab is
 * older than the build now live, in `words`, with Reload, which `reload`
 * answers through the tab's own way out. `gone` is told once it is gone
 * however it went, dismissed, reloaded from, or replaced, so the next reason
 * to reload is asked about again. Shown from outside React, by the tab's
 * root. Note that while the window asks the same reload whole
 * (`useReloadAskedWhole`), the ask is held back and said once it no longer
 * does, as when Settings is opened over it.
 */
export function showReloadToast(words: string, reload: () => void, gone: () => void): void {
  const ask = { words, reload, gone };

  if (reloadAskedWhole) {
    heldReload = ask;

    return;
  }

  sayReload(ask);
}

/**
 * Holds the reload toast back for as long as the caller stands, where
 * `whole`: the window gives way to a screen asking the same reload
 * (`UpdateNeeded`), which a toast over it would only repeat. One already
 * standing is withdrawn and held, and whatever was held is said again once
 * the screen goes while the tab still has reason to reload.
 */
export function useReloadAskedWhole(whole: boolean): void {
  useEffect(() => {
    if (!whole) return;
    reloadAskedWhole = true;

    if (standingReload !== undefined) {
      heldReload = standingReload;
      withdrawToast(RELOAD_SUBJECT);
    }

    return () => {
      reloadAskedWhole = false;
      const held = heldReload;
      heldReload = undefined;

      if (held !== undefined) sayReload(held);
    };
  }, [whole]);
}

/**
 * Reloads the tab the way its reload toast would: through the tab's own way
 * out, so the panel's question about unsaved work stands before it, where
 * the tab's root asked; straight away where it asked nothing yet.
 */
export function reloadAsAsked(): void {
  const ask = heldReload ?? standingReload;

  if (ask === undefined) {
    location.reload();

    return;
  }

  ask.reload();
}

/** Says, once for each version, that the app was updated to the version running. */
export function useUpdatedToast(update: UpdateSnapshot | undefined): void {
  const toast = useToast();
  const { mutate: openChangelog } = useMutation(pressMutation(ACT_KIND.UPDATE_OPEN_CHANGELOG));
  const version = update?.status === UPDATE_STATUS.UPDATED ? update.currentVersion : undefined;
  useEffect(() => {
    if (version === undefined || readAnnounced() === version) return;
    keepAnnounced(version);
    toast({
      words: `Updated to ${version}`,
      tone: STATUS_TONE.COMPLETE,
      glyph: UpdateIcon,
      replayUnmasked: true,
      action: {
        label: "What's new",
        onPress: () => openChangelog(),
        replayUnmasked: true,
      },
    });
  }, [toast, openChangelog, version]);
}

/**
 * Whether the ready toast stands in sight, so the sidebar's pill, which
 * offers the same Restart, stands only while it does not: once it is
 * dismissed, or wherever it is gone otherwise, as when another account
 * signing in emptied the stack.
 */
export function useReadyToastStanding(): boolean {
  return useSelector(readyStanding, (standing) => standing);
}

/**
 * Says, in a toast that stands until it is dismissed, that a newer release
 * is downloaded and waiting on its restart, with Restart, the very act
 * Settings' Restart to update and the sidebar's pill run. Note that one
 * dismissed is not said again for that version, the sidebar's pill standing
 * in its place as the way back to it, and that it is withdrawn once the release no
 * longer waits, as when its install failed.
 */
export function useReadyToast(): void {
  const toast = useToast();
  const withdraw = useWithdrawToast();
  const { mutate: install } = useMutation(pressMutation(ACT_KIND.UPDATE_INSTALL));
  const version = useQuery({ ...appStateQuery, select: selectReadyVersion }).data;
  useEffect(() => {
    if (version === undefined || readDismissed() === version) return;
    toast({
      words: `${PRODUCT_NAME} ${version} is ready to install`,
      detail: "Restart to update.",
      tone: STATUS_TONE.ATTENTION,
      glyph: UpdateIcon,
      replayUnmasked: true,
      subject: READY_SUBJECT,
      persists: true,
      action: { label: "Restart", onPress: () => install(), replayUnmasked: true },
      onDismiss: () => keepDismissed(version),
      onGone: () => readyStanding.setState(() => false),
    });
    // Note that it stands from here, after the one it replaces, if any, was told it is gone.
    readyStanding.setState(() => true);

    return () => withdraw(READY_SUBJECT);
  }, [toast, withdraw, install, version]);
}
