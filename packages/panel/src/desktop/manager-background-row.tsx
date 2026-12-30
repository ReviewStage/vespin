import type { AgentSummary } from "@repo/features/agent-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import { BUTTON_VARIANT, Button, SavedTick, SettingsRow, useFilePicker } from "@repo/ui";
import { MANAGER_BACKGROUND_KIND } from "@repo/wire/agents";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { actMutation } from "../act-mutations.js";
import { refusedShown } from "../failure-report.js";
import {
  MANAGER_PHOTO_ACCEPT,
  managerPhotoRefusal,
  PHOTO_NOT_SAVED,
  stagedManagerPhoto,
} from "../manager-photo.js";
import { ManagerPhoto } from "../tasks/manager-chat-background.js";

const WORDS = {
  LABEL: "Background",
  UPLOAD: "Upload photo",
  REPLACE: "Replace",
  REMOVE: "Remove",
  UPLOADING: "Uploading photo",
  REMOVING: "Removing photo",
  NOT_REMOVED: "The photo was not removed.",
} as const;

export function ManagerBackgroundRow({
  agent,
}: {
  agent: Pick<AgentSummary, "id" | "background">;
}): React.JSX.Element {
  const { background } = agent;
  const photo = background?.kind === MANAGER_BACKGROUND_KIND.PHOTO ? background : undefined;
  const [refusal, setRefusal] = useState<string | undefined>(undefined);
  const [saves, setSaves] = useState(0);

  const settled = (refused: string | undefined) => {
    setRefusal(refused);

    if (refused === undefined) setSaves((count) => count + 1);
  };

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
      settled(staged.refusal);

      return;
    }

    kept.mutate(
      { agentId: agent.id, photo: staged.photo },
      {
        onSuccess: (answer) =>
          settled("failure" in answer ? managerPhotoRefusal(answer) : undefined),
        onError: () => settled(PHOTO_NOT_SAVED),
      },
    );
  };

  const removal = useMutation(actMutation(ACT_KIND.AGENTS_MANAGER_CHANGE));

  const remove = () => {
    setRefusal(undefined);
    removal.mutate(
      { agentId: agent.id, background: null },
      {
        onSuccess: (answer) => settled("failure" in answer ? WORDS.NOT_REMOVED : undefined),
        onError: () => settled(WORDS.NOT_REMOVED),
      },
    );
  };

  const picker = useFilePicker({
    accept: MANAGER_PHOTO_ACCEPT,
    onFiles: ([file]) => {
      if (file !== undefined) void upload(file);
    },
  });

  return (
    <SettingsRow
      label={WORDS.LABEL}
      adornment={<SavedTick saves={saves} />}
      error={refusedShown(refusal, FAILURE_SURFACE.MANAGER_SETTINGS, { agentId: agent.id })}
    >
      {() => (
        <>
          {photo === undefined ? null : (
            <span className="block h-control w-20 flex-none overflow-hidden rounded-control bg-well">
              <ManagerPhoto
                agentId={agent.id}
                background={photo}
                className="block size-full object-cover"
              />
            </span>
          )}
          <Button
            variant={BUTTON_VARIANT.OUTLINE}
            busy={uploading}
            busyLabel={WORDS.UPLOADING}
            disabled={removal.isPending}
            onClick={picker.open}
          >
            {photo === undefined ? WORDS.UPLOAD : WORDS.REPLACE}
          </Button>
          {photo === undefined ? null : (
            <Button
              variant={BUTTON_VARIANT.OUTLINE}
              busy={removal.isPending}
              busyLabel={WORDS.REMOVING}
              disabled={uploading}
              onClick={remove}
            >
              {WORDS.REMOVE}
            </Button>
          )}
          {picker.input}
        </>
      )}
    </SettingsRow>
  );
}
