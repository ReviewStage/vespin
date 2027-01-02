import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import type { ManagerPhotoBackground } from "@repo/wire/agents";
import { useEffect, useState } from "react";
import { useColorScheme } from "react-native";
import { useHostActs } from "../host/host-provider.js";
import { serviceFile } from "../service-file.js";

interface HeldFile {
  readonly pictureId: string;
  readonly uri: string;
}

export function useManagerPhotoFile(
  agentId: string,
  photo: ManagerPhotoBackground | undefined,
): string | undefined {
  const acts = useHostActs();
  const dark = useColorScheme() === "dark";
  const pictureId = dark ? photo?.dark : photo?.light;
  const [held, setHeld] = useState<HeldFile | undefined>(undefined);

  useEffect(() => {
    if (pictureId === undefined) return;
    let live = true;

    serviceFile(acts, { owner: PICTURE_OWNER.AGENT_BACKGROUND, agentId, pictureId }).then(
      ({ uri }) => {
        if (live) setHeld({ pictureId, uri });
      },
      (cause: unknown) => console.error("The background photo was not read.", cause),
    );

    return () => {
      live = false;
    };
  }, [acts, agentId, pictureId]);

  return held?.pictureId === pictureId ? held?.uri : undefined;
}
