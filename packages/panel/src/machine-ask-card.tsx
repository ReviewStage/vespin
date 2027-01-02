import { signedInAccountId } from "@repo/credentials/snapshot";
import { type MachineAskLine, waitingMachineAsks } from "@repo/features/machine-ask-live";
import {
  MACHINE_ASK_BOUNDS,
  MACHINE_ASK_DECISION,
  type MachineAskDecision,
} from "@repo/features/machine-ask-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import { heldValue } from "@repo/host/held-read";
import { machinesQuery, useRead } from "@repo/host/react";
import { STATUS_TONE, useSecond } from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { pressMutation } from "./act-mutations.js";
import { AppAsk } from "./app-ask.js";
import { CommandAsk } from "./command-ask.js";
import { copyThroughShell } from "./copy-feedback.js";
import { useOtherMachinesAsks } from "./machine-asks.js";
import { macAppIconAddress } from "./tasks/mac-apps.js";
import { showToast } from "./toast.js";
import { selectAccount, useAppStateSlice } from "./use-app-state.js";
import { useHeldThroughExit } from "./use-held-through-exit.js";

const SOME_MACHINE = "your machine";

const ANSWER_REFUSED = "Couldn't send your answer.";

function useMachineNames(): ReadonlyMap<string, string> {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const machines = heldValue(useRead(machinesQuery(accountId))) ?? [];

  return new Map(machines.map((machine) => [machine.id, machine.name]));
}

function askShown(
  asks: readonly MachineAskLine[],
  opened: string | undefined,
  now: number,
): MachineAskLine | undefined {
  return (
    asks.find((ask) => ask.id === opened) ?? asks.find((ask) => !ask.lapsed && ask.expiresAt > now)
  );
}

export function MachineAskCard(): React.JSX.Element | null {
  const asks = waitingMachineAsks(useOtherMachinesAsks());
  const [dialogDrawn, setDialogDrawn] = useState(false);

  if (asks.length === 0 && !dialogDrawn) return null;

  return <WaitingMachineAsk asks={asks} onDrawn={setDialogDrawn} />;
}

function WaitingMachineAsk({
  asks,
  onDrawn,
}: {
  asks: readonly MachineAskLine[];
  onDrawn: (drawn: boolean) => void;
}): React.JSX.Element | null {
  const names = useMachineNames();
  const [opened, setOpened] = useState<string | undefined>(undefined);
  const shown = askShown(asks, opened, useSecond());

  const { mutate: answerAsk } = useMutation({
    ...pressMutation(ACT_KIND.MACHINE_ASK_ANSWER),
    onSuccess: (answered) => {
      if (!("failure" in answered)) return;
      showToast({
        words: ANSWER_REFUSED,
        tone: STATUS_TONE.DANGER,
        failure: {
          surface: FAILURE_SURFACE.ACT,
          act: ACT_KIND.MACHINE_ASK_ANSWER,
          cause: answered,
        },
      });
    },
  });

  const { held: ask, onExited } = useHeldThroughExit(shown);
  const drawn = ask !== undefined;

  useEffect(() => setOpened(shown?.id), [shown?.id]);
  useEffect(() => onDrawn(drawn), [onDrawn, drawn]);

  if (ask === undefined) return null;

  const machine = { id: ask.deviceId, name: names.get(ask.deviceId) ?? SOME_MACHINE };
  const open = shown?.id === ask.id;

  const answer = (decision: MachineAskDecision, note?: string) => {
    const { id } = ask;

    answerAsk(note === undefined ? { id, decision } : { id, decision, note });
  };

  const deny = (note: string | undefined) => answer(MACHINE_ASK_DECISION.DENY, note);
  const { subject } = ask;

  if ("command" in subject) {
    return (
      <CommandAsk
        key={ask.id}
        open={open}
        onExited={onExited}
        command={subject.command}
        machine={machine}
        onAllowOnce={() => answer(MACHINE_ASK_DECISION.ALLOW_ONCE)}
        onAllowAlways={() => answer(MACHINE_ASK_DECISION.ALLOW_ALWAYS)}
        onDeny={deny}
        expiresAt={ask.expiresAt}
        noteMaxLength={MACHINE_ASK_BOUNDS.MAX_NOTE_CHARS}
        copy={copyThroughShell}
      />
    );
  }

  return (
    <AppAsk
      key={ask.id}
      open={open}
      onExited={onExited}
      app={{ ...subject.app, iconSrc: macAppIconAddress(subject.app.iconPng) }}
      machine={machine}
      onAllowOnce={() => answer(MACHINE_ASK_DECISION.ALLOW_ONCE)}
      onAllowAlways={() => answer(MACHINE_ASK_DECISION.ALLOW_ALWAYS)}
      onDeny={deny}
      expiresAt={ask.expiresAt}
      noteMaxLength={MACHINE_ASK_BOUNDS.MAX_NOTE_CHARS}
    />
  );
}
