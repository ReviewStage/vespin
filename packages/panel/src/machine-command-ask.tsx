import { ACT_KIND } from "@repo/host/acts";
import { isMachineShellAsk, type MachineCommandAsk } from "@repo/host/app-state";
import {
  MACHINE_COMMAND_DECISION,
  MACHINE_COMMAND_NOTE_MAX_CHARS,
  type MachineCommandDecision,
} from "@repo/host/contract";
import { AppAsk, CommandAsk } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { pressMutation } from "./act-mutations.js";
import { copyThroughShell } from "./copy-feedback.js";
import { appStateQuery, selectMachineCommands } from "./use-app-state.js";
import { useHeldThroughExit } from "./use-held-through-exit.js";

function firstAsk(asks: readonly MachineCommandAsk[] | undefined): MachineCommandAsk | undefined {
  return asks?.[0];
}

function iconAddress(iconPng: string | undefined): string | undefined {
  return iconPng === undefined ? undefined : `data:image/png;base64,${iconPng}`;
}

export function MachineCommandAskDialog(): React.JSX.Element | null {
  const waiting = firstAsk(
    useQuery({ ...appStateQuery, select: selectMachineCommands }).data?.asks,
  );

  const { mutate: answerAsk } = useMutation(pressMutation(ACT_KIND.MACHINE_COMMAND_ANSWER));
  const { held: ask, onExited } = useHeldThroughExit(waiting);

  if (ask === undefined) return null;
  const answer = (decision: MachineCommandDecision) => answerAsk({ id: ask.id, decision });

  const deny = (note: string | undefined) =>
    answerAsk({
      id: ask.id,
      decision: MACHINE_COMMAND_DECISION.DENY,
      ...(note === undefined ? undefined : { note }),
    });

  if (!isMachineShellAsk(ask)) {
    return (
      <AppAsk
        key={ask.id}
        open={waiting !== undefined}
        onExited={onExited}
        app={{ ...ask.app, iconSrc: iconAddress(ask.app.iconPng) }}
        onAllowOnce={() => answer(MACHINE_COMMAND_DECISION.ALLOW_ONCE)}
        onAllowAlways={() => answer(MACHINE_COMMAND_DECISION.ALLOW_ALWAYS)}
        onDeny={deny}
        expiresAt={ask.expiresAt}
        noteMaxLength={MACHINE_COMMAND_NOTE_MAX_CHARS}
      />
    );
  }

  return (
    <CommandAsk
      key={ask.id}
      open={waiting !== undefined}
      onExited={onExited}
      command={ask.command}
      onAllowOnce={() => answer(MACHINE_COMMAND_DECISION.ALLOW_ONCE)}
      onAllowAlways={() => answer(MACHINE_COMMAND_DECISION.ALLOW_ALWAYS)}
      onDeny={deny}
      expiresAt={ask.expiresAt}
      noteMaxLength={MACHINE_COMMAND_NOTE_MAX_CHARS}
      copy={copyThroughShell}
    />
  );
}
