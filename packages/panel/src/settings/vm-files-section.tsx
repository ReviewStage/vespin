import { VM_FOLDER_REFUSAL } from "@repo/features/agent-view";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_UNREACHED_WORDS } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import type { AppThisMacVmFiles } from "@repo/host/app-state";
import {
  BUTTON_VARIANT,
  Button,
  Checkbox,
  CONFIRM_LOSS,
  ConfirmDialog,
  SETTINGS_ROW_STATE,
  SettingsRow,
  SettingsRowStateLine,
  SettingsSection,
  STATUS_TONE,
  useConfirmDialog,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { actMutation } from "../act-mutations.js";
import { useConfirmAct } from "../confirm-act.js";
import { confirmFailure } from "../failure-report.js";
import { useThisMac } from "../machine-name.js";
import { showToast } from "../toast.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";

const WORDS = {
  CAPTION:
    "Where the VMs agents run in keep their disks. They can take tens of GB, so a large drive helps.",
  LABEL: "Folder",
  DEFAULT: "In your home folder",
  HOME: "your home folder",
  CHANGE: "Change…",
  CHOOSING: "Choosing",
  USE_DEFAULT: "Use Default",
  CHOOSE_FAILED: "Could not choose a folder. Try again.",
  MOVE_FAILED: "Could not move VM files. Try again.",
  OLD_LEFT: "VM files moved, but the old ones couldn't all be deleted.",
  DELETE_OLD: "Delete the old VM files",
} as const;

const VOLUME_NAMES = new Map([
  ["exfat", "an exFAT"],
  ["msdos", "a FAT"],
  ["hfs", "a Mac OS Extended"],
  ["ntfs", "an NTFS"],
  ["smbfs", "a network"],
  ["nfs", "a network"],
  ["afpfs", "a network"],
  ["webdav", "a network"],
]);

function refusedWords(refused: NonNullable<AppThisMacVmFiles["refused"]>): string {
  if (refused.reason === VM_FOLDER_REFUSAL.MISSING) {
    return "This folder isn't there, so agents on this Mac can't start VMs. Connect its drive, or choose another folder.";
  }

  if (refused.reason === VM_FOLDER_REFUSAL.VOLUME && refused.volume !== undefined) {
    const volume = VOLUME_NAMES.get(refused.volume) ?? `a ${refused.volume}`;

    return `This folder is on ${volume} volume, which can't hold VM files safely. Choose a folder on an APFS volume.`;
  }

  return "macOS couldn't read this folder's volume, so agents on this Mac can't start VMs. Choose another folder.";
}

const ACCEPTED: ActionResult = { status: ACTION_RESULT_STATUS.ACCEPTED };

const UNREACHED: ActionResult = {
  status: ACTION_RESULT_STATUS.REJECTED,
  reason: ACT_UNREACHED_WORDS,
};

interface MoveAsked {
  readonly folder: string | null;
  readonly shown: string;
}

function moveQuestion(asked: MoveAsked | undefined) {
  return {
    title: asked?.folder === null ? "Move VM files back to your home folder?" : "Move VM files?",
    body: `Agents running on this Mac stop now. From now on, VMs keep their files in ${asked?.shown ?? ""} and start fresh on their next run. Nothing is copied over.`,
    bodyReplayMasked: true,
    verb: "Move VM Files",
    running: "Moving",
    loss: CONFIRM_LOSS.IRREVERSIBLE,
  };
}

function VmFilesRows({ vmFiles }: { vmFiles: AppThisMacVmFiles }): React.JSX.Element {
  const choosing = useMutation(actMutation(ACT_KIND.HOSTS_THIS_MAC_VM_FOLDER_CHOOSE));

  const { mutateAsync: sendMove, ...moving } = useMutation(
    actMutation(ACT_KIND.HOSTS_THIS_MAC_VM_FOLDER_SET),
  );

  const [asked, setAsked] = useState<MoveAsked | undefined>(undefined);
  const [deleteOld, setDeleteOld] = useState(true);

  const movingAct = useConfirmAct(moving, {
    send: () =>
      asked === undefined
        ? Promise.resolve()
        : sendMove({ folder: asked.folder, deleteOld }).then((answer) => {
            if ("oldLeft" in answer && answer.oldLeft !== undefined) {
              showToast({
                words: WORDS.OLD_LEFT,
                detail: answer.oldLeft,
                tone: STATUS_TONE.ATTENTION,
              });
            }
          }),
    answered: (answer) => {
      if ("failure" in answer) {
        return {
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: answer.refused === undefined ? WORDS.MOVE_FAILED : refusedWords(answer.refused),
        };
      }

      return ACCEPTED;
    },
    failed: () => UNREACHED,
  });

  const confirm = useConfirmDialog(
    { subject: asked !== undefined, surfaceOpen: true },
    movingAct,
    confirmFailure(FAILURE_SURFACE.THIS_MAC_SET),
  );

  const ask = (next: MoveAsked) => {
    setAsked(next);
    setDeleteOld(true);
    confirm.ask();
  };

  const choose = () => {
    choosing
      .mutateAsync({})
      .catch(() => undefined)
      .then((answer) => {
        if (answer !== undefined && "canceled" in answer) return;

        if (answer !== undefined && "folder" in answer && answer.refused === undefined) {
          ask({ folder: answer.folder, shown: answer.folder });

          return;
        }

        showToast({
          words:
            answer !== undefined && "refused" in answer && answer.refused !== undefined
              ? refusedWords(answer.refused)
              : WORDS.CHOOSE_FAILED,
          tone: STATUS_TONE.DANGER,
          failure: { surface: FAILURE_SURFACE.THIS_MAC_SET, cause: answer },
        });
      });
  };

  const busy = choosing.isPending || confirm.busy;

  return (
    <>
      <SettingsRow
        label={WORDS.LABEL}
        description={
          <>
            <ReplayPrivate>{vmFiles.folder}</ReplayPrivate>
            {vmFiles.chosen ? null : ` · ${WORDS.DEFAULT}`}
          </>
        }
      >
        {() => (
          <>
            {vmFiles.chosen ? (
              <Button
                variant={BUTTON_VARIANT.OUTLINE}
                disabled={busy}
                onClick={() => ask({ folder: null, shown: WORDS.HOME })}
              >
                {WORDS.USE_DEFAULT}
              </Button>
            ) : null}
            <Button
              variant={BUTTON_VARIANT.OUTLINE}
              disabled={confirm.busy}
              busy={choosing.isPending}
              busyLabel={WORDS.CHOOSING}
              onClick={choose}
            >
              {WORDS.CHANGE}
            </Button>
          </>
        )}
      </SettingsRow>
      {vmFiles.refused === undefined ? null : (
        <SettingsRow
          label={null}
          description={
            <SettingsRowStateLine state={SETTINGS_ROW_STATE.ATTENTION}>
              {refusedWords(vmFiles.refused)}
            </SettingsRowStateLine>
          }
        />
      )}
      <ConfirmDialog open confirm={confirm} question={moveQuestion(asked)}>
        <Checkbox
          checked={deleteOld}
          onChange={setDeleteOld}
          detail={<ReplayPrivate>{vmFiles.folder}</ReplayPrivate>}
        >
          {WORDS.DELETE_OLD}
        </Checkbox>
      </ConfirmDialog>
    </>
  );
}

export function VmFilesSection(): React.JSX.Element | null {
  const vmFiles = useThisMac()?.vmFiles;

  if (vmFiles === undefined) return null;

  return (
    <SettingsSection {...settingsSectionHead(SECTION.VM_FILES)} caption={WORDS.CAPTION}>
      <VmFilesRows vmFiles={vmFiles} />
    </SettingsSection>
  );
}
