import { signedInAccountId } from "@repo/credentials/snapshot";
import { type MachineAskLine, waitingMachineAsks } from "@repo/features/machine-ask-live";
import { MACHINE_ASK_DECISION, type MachineAskDecision } from "@repo/features/machine-ask-wire";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccount } from "@repo/host/app-state-reads";
import { heldValue } from "@repo/host/held-read";
import {
  machineAsksQuery,
  machinesQuery,
  useAppState,
  useHostActs,
  useRead,
} from "@repo/host/react";
import { BUZZ, MachineAskSheet } from "@repo/ui-native";

import { useEffect, useMemo, useState } from "react";
import { useMenuPictures } from "../menu-photos.js";
import { useWrite } from "../use-write.js";

const MACHINE_ASK_WORDS = {
  REFUSED: "Couldn't answer the machine's ask.",
  SOME_MACHINE: "your machine",
} as const;

const NO_ASKS: readonly MachineAskLine[] = [];

const NO_ADDRESSES: readonly string[] = [];

export function MachineAsks({
  signedIn,
  onShown,
}: {
  readonly signedIn: boolean;
  readonly onShown: (shown: boolean) => void;
}) {
  const acts = useHostActs();
  const write = useWrite();
  const account = useAppState(selectAccount);
  const accountId = signedIn && account !== undefined ? signedInAccountId(account) : undefined;
  const held = heldValue(useRead(machineAsksQuery(accountId))) ?? NO_ASKS;
  const machines = heldValue(useRead(machinesQuery(accountId)));

  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const [opened, setOpened] = useState<string | undefined>(undefined);
  const asks = waitingMachineAsks(held).filter((ask) => !dismissed.has(ask.id));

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

  const answer = (decision: MachineAskDecision, note?: string) => {
    const id = shown.id;

    void write(
      () =>
        acts[ACT_KIND.MACHINE_ASK_ANSWER](
          note === undefined ? { id, decision } : { id, decision, note },
        ),
      {
        refused: (answered) => ("failure" in answered ? MACHINE_ASK_WORDS.REFUSED : undefined),
        went: BUZZ.SUCCESS,
      },
    );
  };

  const { subject } = shown;

  return (
    <MachineAskSheet
      key={shown.id}
      presented
      machine={
        machines?.find(({ id }) => id === shown.deviceId)?.name ?? MACHINE_ASK_WORDS.SOME_MACHINE
      }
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
      onAllow={(decision) => answer(decision)}
      onDeny={(note) => answer(MACHINE_ASK_DECISION.DENY, note)}
      onDismiss={() => setDismissed((was) => new Set(was).add(shown.id))}
    />
  );
}
