import { signedInAccountId } from "@repo/credentials/snapshot";
import type { MachineAskLine } from "@repo/features/machine-ask-live";
import {
  MACHINE_ASK_BOUNDS,
  MACHINE_ASK_DECISION,
  type MachineAskDecision,
} from "@repo/features/machine-ask-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import { STATUS_TONE, useSecond } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { pressMutation } from "./act-mutations.js";
import { AppAsk } from "./app-ask.js";
import { CommandAsk } from "./command-ask.js";
import { copyThroughShell } from "./copy-feedback.js";
import { machinesQuery } from "./live-reads.js";
import { useOtherMachinesAsks } from "./machine-asks.js";
import { macAppIconAddress } from "./tasks/mac-apps.js";
import { showToast } from "./toast.js";
import { selectAccount, useAppStateSlice } from "./use-app-state.js";
import { useHeldThroughExit } from "./use-held-through-exit.js";

const SOME_MACHINE = "your machine";

const ANSWER_REFUSED = "Couldn't send your answer.";

function useMachineNames(): ReadonlyMap<string, string> {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const machines = useQuery(machinesQuery(accountId)).data ?? [];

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

function without(asks: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(asks);
  next.delete(id);

  return next;
}

export function MachineAskCard(): React.JSX.Element | null {
  const names = useMachineNames();
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const [opened, setOpened] = useState<string | undefined>(undefined);
  const chosen = askShown(useOtherMachinesAsks(), opened, useSecond());
  const shown = chosen !== undefined && answered.has(chosen.id) ? undefined : chosen;
  const press = pressMutation(ACT_KIND.MACHINE_ASK_ANSWER);

  const { mutate: answerAsk } = useMutation({
    ...press,
    onError: (cause, variables, ...rest) => {
      setAnswered((was) => without(was, variables.id));
      press.onError?.(cause, variables, ...rest);
    },
    onSuccess: (answered, variables) => {
      if (!("failure" in answered)) return;
      setAnswered((was) => without(was, variables.id));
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

  useEffect(() => setOpened(chosen?.id), [chosen?.id]);

  if (ask === undefined) return null;

  const machine = { id: ask.deviceId, name: names.get(ask.deviceId) ?? SOME_MACHINE };
  const open = shown?.id === ask.id;

  const answer = (decision: MachineAskDecision, note?: string) => {
    const { id } = ask;

    setAnswered((was) => new Set(was).add(id));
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
