import type { ListedAgent } from "@repo/features/agent-wire";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { MANAGER_BACKGROUND_WORDS } from "@repo/features/manager-background-words";
import { ACT_UNREACHED_WORDS } from "@repo/features/words";
import { PHOTO_WORDS } from "@repo/features/workspace-settings-words";
import { ACT_KIND } from "@repo/host/acts";
import {
  ActionRow,
  ChatBackgroundRow,
  ConfirmAsk,
  FOOTER_TONE,
  GLYPH,
  ListSection,
  LoadingRow,
  MenuRow,
  ROW_GROUND,
  useAsyncAction,
} from "@repo/ui-native";
import { MANAGER_BACKGROUND_KIND } from "@repo/wire/agents";
import { useState } from "react";
import { useFeatureFlag } from "../early-access.js";
import { useHostActs } from "../host/host-provider.js";
import { pickManagerPhoto, sendManagerPhoto } from "../manager-photo.js";
import { PICKER_FAILED } from "../use-attached-pictures.js";
import { refusalOf, useWrite } from "../use-write.js";
import { useManagerPhotoFile } from "./use-manager-photo-file.js";

const PREVIEW = "Chat background";

const UPLOADING = "Uploading photo";

export function ManagerBackgroundSection({
  agent,
  settled,
}: {
  readonly agent: ListedAgent;
  readonly settled: boolean;
}) {
  const shown = useFeatureFlag(FEATURE_FLAG.MANAGER_CHAT_BACKGROUNDS);
  const acts = useHostActs();
  const write = useWrite();
  const upload = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const removal = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const [removing, setRemoving] = useState(false);
  const { id: agentId, background } = agent;
  const photo = background?.kind === MANAGER_BACKGROUND_KIND.PHOTO ? background : undefined;
  const file = useManagerPhotoFile(agentId, shown ? photo : undefined);

  if (!shown) return null;

  const disabled = !settled || removal.running;

  const pick = () => {
    upload.clear();
    removal.clear();
    pickManagerPhoto().then(
      (uri) => {
        if (uri === undefined) return;

        void upload.run(() =>
          refusalOf(
            write,
            () => sendManagerPhoto(acts, agentId, uri),
            (refusal) => refusal,
          ),
        );
      },
      (cause: unknown) => {
        console.error(PICKER_FAILED, cause);
        upload.refuse(PICKER_FAILED);
      },
    );
  };

  const remove = () => {
    setRemoving(false);
    upload.clear();
    void removal.run(() =>
      refusalOf(
        write,
        () => acts[ACT_KIND.AGENTS_MANAGER_CHANGE]({ agentId, background: null }),
        (answer) => ("failure" in answer ? MANAGER_BACKGROUND_WORDS.NOT_DELETED : undefined),
      ),
    );
  };

  return (
    <>
      <ListSection
        title={MANAGER_BACKGROUND_WORDS.LABEL}
        footer={upload.refusal ?? removal.refusal}
        footerTone={FOOTER_TONE.FAILURE}
      >
        {photo === undefined ? null : <ChatBackgroundRow label={PREVIEW} file={file} />}
        {upload.running ? (
          <LoadingRow words={UPLOADING} ground={ROW_GROUND.RAISED} />
        ) : photo === undefined ? (
          <ActionRow
            label={PHOTO_WORDS.ADD}
            symbol={GLYPH.IMAGE}
            disabled={disabled}
            onPress={pick}
          />
        ) : (
          <MenuRow
            label={PHOTO_WORDS.CHANGE}
            symbol={GLYPH.IMAGE}
            acts={
              disabled
                ? []
                : [
                    { label: PHOTO_WORDS.REPLACE, onPress: pick },
                    {
                      label: PHOTO_WORDS.DELETE,
                      symbol: GLYPH.DELETE,
                      destructive: true,
                      onPress: () => setRemoving(true),
                    },
                  ]
            }
          />
        )}
      </ListSection>
      <ConfirmAsk
        title={MANAGER_BACKGROUND_WORDS.DELETE_QUESTION}
        message={MANAGER_BACKGROUND_WORDS.DELETE_BODY}
        act={PHOTO_WORDS.DELETE}
        destructive
        presented={removing}
        onDismiss={() => setRemoving(false)}
        onAct={remove}
      />
    </>
  );
}
