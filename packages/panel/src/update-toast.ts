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

const ANNOUNCED_KEY = "app.update-announced";

const READY_SUBJECT = "update-ready";

const RELOAD_SUBJECT = "update-reload";

const RELOAD_DETAIL = "Reload to update.";

interface ReloadAsk {
  readonly words: string;
  readonly reload: () => void;
  readonly gone: () => void;
}

let reloadAskedWhole = false;

let standingReload: ReloadAsk | undefined;

let heldReload: ReloadAsk | undefined;

const readyStanding = createStore(false);

const DISMISSED_KEY = "app.update-ready-dismissed";

function readAnnounced(): string | null {
  return Option.getOrNull(readKeptOption(ANNOUNCED_KEY, Schema.String));
}

function keepAnnounced(version: string): void {
  writeKept(ANNOUNCED_KEY, Schema.String, version);
}

function readDismissed(): string | null {
  return Option.getOrNull(readKeptOption(DISMISSED_KEY, Schema.String));
}

function keepDismissed(version: string): void {
  writeKept(DISMISSED_KEY, Schema.String, version);
}

function selectReadyVersion(state: AppStateSnapshot): string | undefined {
  const { run, update } = state;

  if (run.fixtureMode === true || !run.capabilities.includes(HOST_CAPABILITY.UPDATES)) {
    return undefined;
  }

  if (!update.installSupported || update.status !== UPDATE_STATUS.READY) return undefined;

  return update.latestVersion;
}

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

export function showReloadToast(words: string, reload: () => void, gone: () => void): void {
  const ask = { words, reload, gone };

  if (reloadAskedWhole) {
    heldReload = ask;

    return;
  }

  sayReload(ask);
}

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

export function reloadAsAsked(): void {
  const ask = heldReload ?? standingReload;

  if (ask === undefined) {
    location.reload();

    return;
  }

  ask.reload();
}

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

export function useReadyToastStanding(): boolean {
  return useSelector(readyStanding, (standing) => standing);
}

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
    readyStanding.setState(() => true);

    return () => withdraw(READY_SUBJECT);
  }, [toast, withdraw, install, version]);
}
