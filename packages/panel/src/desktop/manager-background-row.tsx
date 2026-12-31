import type { AgentSummary } from "@repo/features/agent-wire";
import { MANAGER_BACKGROUND_WORDS } from "@repo/features/manager-background-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { PHOTO_WORDS } from "@repo/features/workspace-settings-words";
import { ACT_KIND } from "@repo/host/acts";
import {
  CONFIRM_LOSS,
  ConfirmDialog,
  PHOTO_TILE_SIZE,
  PhotoTile,
  SettingsRow,
  useConfirmDialog,
  useFilePicker,
} from "@repo/ui";
import { ACTION_RESULT_STATUS } from "@repo/wire";
import { MANAGER_BACKGROUND_KIND } from "@repo/wire/agents";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { actMutation } from "../act-mutations.js";
import { ANSWER_ACCEPTED, useConfirmAct } from "../confirm-act.js";
import { confirmFailure, refusedShown } from "../failure-report.js";
import {
  MANAGER_PHOTO_ACCEPT,
  managerPhotoRefusal,
  PHOTO_NOT_SAVED,
  stagedManagerPhoto,
} from "../manager-photo.js";
import { ManagerPhoto } from "../tasks/manager-chat-background.js";

const DELETE_QUESTION = {
  title: MANAGER_BACKGROUND_WORDS.DELETE_QUESTION,
  body: MANAGER_BACKGROUND_WORDS.DELETE_BODY,
  verb: PHOTO_WORDS.DELETE,
  running: PHOTO_WORDS.DELETE_RUNNING,
  loss: CONFIRM_LOSS.IRREVERSIBLE,
} as const;

const NOT_DELETED = {
  status: ACTION_RESULT_STATUS.REJECTED,
  reason: MANAGER_BACKGROUND_WORDS.NOT_DELETED,
} as const;

const LINE = "block h-ui-2 rounded-ui-full bg-foreground";

function Message({ className }: { className: string }): React.JSX.Element {
  return (
    <span className="flex gap-ui-4">
      <span className="block size-ui-8 flex-none rounded-ui-full bg-foreground/60" />
      <span className="flex flex-auto flex-col gap-ui-4 pt-ui-2">
        <span className={`${LINE} w-1/3 opacity-80`} />
        <span className={`${LINE} ${className} opacity-50`} />
      </span>
    </span>
  );
}

function ChatInMiniature(): React.JSX.Element {
  return (
    <span className="absolute inset-0 flex flex-col gap-ui-6 p-ui-8" aria-hidden="true">
      <Message className="w-5/6" />
      <Message className="w-1/2" />
      <span className="mt-auto block h-ui-10 rounded-ui-6 bg-ground/70" />
    </span>
  );
}

export function ManagerBackgroundRow({
  agent,
}: {
  agent: Pick<AgentSummary, "id" | "background">;
}): React.JSX.Element {
  const { background } = agent;
  const photo = background?.kind === MANAGER_BACKGROUND_KIND.PHOTO ? background : undefined;
  const [refusal, setRefusal] = useState<string | undefined>(undefined);
  const [staging, setStaging] = useState(false);
  const kept = useMutation(actMutation(ACT_KIND.AGENTS_MANAGER_CHANGE));
  const uploading = staging || kept.isPending;

  const upload = async (file: File) => {
    setRefusal(undefined);
    setStaging(true);

    const staged = await stagedManagerPhoto(agent.id, file).catch(() => ({
      refusal: PHOTO_NOT_SAVED,
    }));

    setStaging(false);

    if ("refusal" in staged) {
      setRefusal(staged.refusal);

      return;
    }

    kept.mutate(
      { agentId: agent.id, photo: staged.photo },
      {
        onSuccess: (answer) =>
          setRefusal("failure" in answer ? managerPhotoRefusal(answer) : undefined),
        onError: () => setRefusal(PHOTO_NOT_SAVED),
      },
    );
  };

  const removal = useMutation(actMutation(ACT_KIND.AGENTS_MANAGER_CHANGE));

  const removeAct = useConfirmAct(removal, {
    send: () => removal.mutateAsync({ agentId: agent.id, background: null }),
    answered: (answer) => ("failure" in answer ? NOT_DELETED : ANSWER_ACCEPTED),
    failed: () => NOT_DELETED,
  });

  const remove = useConfirmDialog(
    removeAct,
    confirmFailure(FAILURE_SURFACE.MANAGER_SETTINGS, { agentId: agent.id }),
    { subject: photo !== undefined },
  );

  const picker = useFilePicker({
    accept: MANAGER_PHOTO_ACCEPT,
    onFiles: ([file]) => {
      if (file !== undefined) void upload(file);
    },
  });

  return (
    <>
      <SettingsRow
        label={MANAGER_BACKGROUND_WORDS.LABEL}
        error={refusedShown(refusal, FAILURE_SURFACE.MANAGER_SETTINGS, { agentId: agent.id })}
      >
        {() => (
          <PhotoTile
            size={PHOTO_TILE_SIZE.WIDE}
            set={photo !== undefined}
            picker={{
              ...picker,
              open: () => {
                setRefusal(undefined);
                picker.open();
              },
            }}
            onRemove={photo === undefined || uploading ? undefined : remove.ask}
            disabled={remove.busy}
            uploading={uploading}
          >
            {photo === undefined ? undefined : (
              <span className="absolute inset-0 overflow-hidden rounded-held bg-well">
                <ManagerPhoto
                  agentId={agent.id}
                  background={photo}
                  className="block size-full object-cover"
                />
                <ChatInMiniature />
              </span>
            )}
          </PhotoTile>
        )}
      </SettingsRow>
      <ConfirmDialog open confirm={remove} question={DELETE_QUESTION} />
    </>
  );
}
