import { signedInAccountId } from "@repo/credentials/snapshot";
import { LIVE_READ } from "@repo/features/live-wire";
import { type MachineAskLine, waitingMachineAsks } from "@repo/features/machine-ask-live";
import { MACHINE_ASK_DECISION, type MachineAskDecision } from "@repo/features/machine-ask-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccount } from "@repo/host/app-state-reads";
import { BUZZ, MachineAskSheet } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useMenuPictures } from "../menu-photos.js";
import { useWrite } from "../use-write.js";

const MACHINE_ASK_WORDS = {
  REFUSED: "Couldn't answer the machine's ask.",
  SOME_MACHINE: "your machine",
} as const;

const NO_ASKS: readonly MachineAskLine[] = [];

const NO_ADDRESSES: readonly string[] = [];

function heldAsks(accountId: string) {
  return (state: AppStateSnapshot) => state[LIVE_READ.MACHINE_ASKS][accountId]?.rows;
}

function heldMachineNames(accountId: string) {
  return (state: AppStateSnapshot) =>
    state[LIVE_READ.MACHINES][accountId]?.rows?.map(
      (machine) => [machine.id, machine.name] as const,
    );
}

export function MachineAsks({
  signedIn,
  onShown,
}: {
  readonly signedIn: boolean;
  readonly onShown: (shown: boolean) => void;
}) {
  const acts = useHostActs();
  const write = useWrite();
  const account = useQuery({ ...appStateQuery, select: selectAccount }).data;
  const accountId = signedIn && account !== undefined ? signedInAccountId(account) : undefined;
  const key = accountId ?? "";
  useLiveFollow(accountId, () => acts[ACT_KIND.MACHINE_ASKS_FOLLOW]());
  useLiveFollow(accountId, () => acts[ACT_KIND.MACHINES_FOLLOW]());

  const held =
    useQuery({ ...appStateQuery, select: useCallback(heldAsks(key), [key]) }).data ?? NO_ASKS;

  const names = new Map(
    useQuery({ ...appStateQuery, select: useCallback(heldMachineNames(key), [key]) }).data ?? [],
  );

  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set());
  const [opened, setOpened] = useState<string | undefined>(undefined);
  const asks = waitingMachineAsks(held).filter((ask) => !settled.has(ask.id));

  const shown =
    asks.find((ask) => ask.id === opened) ??
    asks.find((ask) => !ask.lapsed && ask.expiresAt > Date.now());

  useEffect(() => setOpened(shown?.id), [shown?.id]);

  const asking = shown !== undefined;

  useEffect(() => onShown(asking), [asking, onShown]);

  const app = shown !== undefined && "app" in shown.subject ? shown.subject.app : undefined;

  const iconAddress =
    app?.iconPng === undefined ? undefined : `data:image/png;base64,${app.iconPng}`;

  const { fileOf: iconFileOf } = useMenuPictures(
    useMemo(() => (iconAddress === undefined ? NO_ADDRESSES : [iconAddress]), [iconAddress]),
  );

  if (shown === undefined) return null;

  const settle = () => setSettled((was) => new Set(was).add(shown.id));

  const answer = async (decision: MachineAskDecision, note?: string) => {
    settle();
    const id = shown.id;

    const went = await write(
      () =>
        acts[ACT_KIND.MACHINE_ASK_ANSWER](
          note === undefined ? { id, decision } : { id, decision, note },
        ),
      {
        refused: (answered) => ("failure" in answered ? MACHINE_ASK_WORDS.REFUSED : undefined),
        went: BUZZ.SUCCESS,
      },
    );

    if (!went) {
      setSettled((was) => {
        const next = new Set(was);
        next.delete(id);

        return next;
      });
    }
  };

  const { subject } = shown;

  return (
    <MachineAskSheet
      key={shown.id}
      presented
      machine={names.get(shown.deviceId) ?? MACHINE_ASK_WORDS.SOME_MACHINE}
      subject={
        "command" in subject
          ? { command: subject.command }
          : {
              app: {
                name: subject.app.name,
                bundleId: subject.app.bundleId,
                icon: iconAddress === undefined ? undefined : iconFileOf(iconAddress),
              },
            }
      }
      expiresAt={shown.expiresAt}
      onAllow={(decision) => void answer(decision)}
      onDeny={(note) => void answer(MACHINE_ASK_DECISION.DENY, note)}
      onDismiss={settle}
    />
  );
}
