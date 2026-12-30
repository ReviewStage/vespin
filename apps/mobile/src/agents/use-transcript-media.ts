import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import {
  addressedMediaIds,
  keptMembers,
  type PictureRef,
  shownMediaIds,
  shownPictureIds,
  type TranscriptItem,
  useKept,
} from "@repo/ui-native";

import { useCallback, useMemo } from "react";
import { openInSafari } from "../open-link.js";
import { usePictures } from "../use-pictures.js";
import { useAgentMedia } from "./use-agent.js";

export interface TranscriptMedia {
  readonly pictureRef: (pictureId: string) => PictureRef;
  readonly mediaSource: (mediaId: string) => PictureRef | null | undefined;
  readonly onRetryMedia: (mediaId: string) => void;
  readonly onOpenElsewhere: (() => void) | undefined;
}

export function useTranscriptMedia({
  agentId,
  address,
  items,
  near,
}: {
  readonly agentId: string;
  readonly address: string | undefined;
  readonly items: readonly TranscriptItem[];
  readonly near: readonly TranscriptItem[];
}): TranscriptMedia {
  const addressed = useKept(
    useMemo(() => addressedMediaIds(items), [items]),
    keptMembers,
  );

  const pictureIds = useMemo(() => shownPictureIds(near), [near]);

  const fileIds = useMemo(
    () => shownMediaIds(near).filter((each) => !addressed.has(each)),
    [near, addressed],
  );

  const { refOf, retry: retryPicture } = usePictures(PICTURE_OWNER.AGENT, agentId, pictureIds);
  const { sources, retry: retryFile } = useAgentMedia(agentId, fileIds);

  const mediaSource = useCallback(
    (mediaId: string) => (addressed.has(mediaId) ? refOf(mediaId) : sources.get(mediaId)),
    [addressed, refOf, sources],
  );

  return {
    pictureRef: refOf,
    mediaSource,
    onRetryMedia: (mediaId) =>
      addressed.has(mediaId) ? retryPicture(mediaId) : retryFile(mediaId),
    onOpenElsewhere: address === undefined ? undefined : () => openInSafari(address),
  };
}
