import { machineName } from "@repo/features/machine-name";
import {
  type CallMachine,
  type MachineNotRun,
  NOT_RUN_OUTCOME,
} from "@repo/features/tool-call-model";
import { NOTE_LINE_LOOK, NoteLine } from "@repo/ui";
import { personActor } from "@repo/ui/actor-model";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";
import { ActorRef } from "../actor-ref.js";
import { useThisMac } from "../machine-name.js";
import { useMemberDirectory } from "../member-directory.js";

const ANSWERED_ON: ReadonlySet<MachineNotRun["outcome"]> = new Set([
  NOT_RUN_OUTCOME.DECLINED,
  NOT_RUN_OUTCOME.UNANSWERED,
  NOT_RUN_OUTCOME.NO_ANSWER,
]);

function AnsweredOn({
  notRun,
  machine,
}: {
  notRun: MachineNotRun;
  machine: CallMachine;
}): ReactNode {
  const { members, readerId, former } = useMemberDirectory();
  const thisMac = useThisMac();
  const words = machineName({ deviceId: machine.id, name: machine.name }, [], thisMac);

  switch (notRun.outcome) {
    case NOT_RUN_OUTCOME.DECLINED:
      return (
        <>
          <ActorRef actor={personActor(machine.owner, members, readerId, former)} sentence />{" "}
          declined it on <ReplayPrivate>{words}</ReplayPrivate>.
        </>
      );
    case NOT_RUN_OUTCOME.UNANSWERED:
      return (
        <>
          Asked on <ReplayPrivate>{words}</ReplayPrivate>, and no one answered in time.
        </>
      );
    case NOT_RUN_OUTCOME.NO_ANSWER:
      return (
        <>
          <ReplayPrivate>{words}</ReplayPrivate> never said what came of it.
        </>
      );
    default:
      return null;
  }
}

export function MachineNotRunNote({
  notRun,
  machine,
}: {
  notRun: MachineNotRun;
  machine: CallMachine | undefined;
}): ReactNode {
  return (
    <>
      {notRun.reason === "" ? null : (
        <NoteLine look={NOTE_LINE_LOOK.INSET} selectable data-tool-not-run="">
          <ReplayPrivate>{notRun.reason}</ReplayPrivate>
        </NoteLine>
      )}
      {machine === undefined || !ANSWERED_ON.has(notRun.outcome) ? null : (
        <NoteLine look={NOTE_LINE_LOOK.INSET}>
          <AnsweredOn notRun={notRun} machine={machine} />
        </NoteLine>
      )}
    </>
  );
}
