import {
  PRODUCT_PICTURE_KIND,
  PRODUCT_SURFACE_EVENT,
  type ProductPictureKind,
} from "@repo/features/analytics";
import { FACE_KIND_LOST, PICTURE_MEDIA } from "@repo/features/picture-failure";
import { type FaceLost, FaceLostProvider } from "@repo/ui-native";
import { type ReactNode, useCallback } from "react";
import { AppState } from "react-native";
import { reportPictureLoss } from "./crash-reports.js";
import { useHostCount } from "./host/host-provider.js";
import { appState } from "./host/use-app-state.js";
import { APP_BUILD } from "./installed-build.js";
import { type PictureLoss, pictureLossesOnce } from "./picture-losses.js";

const tellOnce = pictureLossesOnce();

const online = () => appState.now()?.network.online ?? true;

export function usePictureLost(
  kind: ProductPictureKind,
): (id: string, loss: Omit<PictureLoss, "kind">) => void {
  const count = useHostCount();

  return useCallback(
    (id, loss) => {
      if (AppState.currentState !== "active") return;
      tellOnce(
        id,
        { ...loss, kind },
        {
          online,
          tell: (told) => {
            reportPictureLoss(told);
            count(PRODUCT_SURFACE_EVENT.PICTURE_FAILED, {
              picture_media: told.media,
              picture_kind: told.kind,
              picture_failure: told.failure,
              picture_renews: told.renews,
              ...APP_BUILD,
            });
          },
        },
      );
    },
    [count, kind],
  );
}

export function FacesLostCounted({ children }: { readonly children: ReactNode }) {
  const avatarLost = usePictureLost(PRODUCT_PICTURE_KIND.AVATAR);
  const attachmentLost = usePictureLost(PRODUCT_PICTURE_KIND.ATTACHMENT);

  const faceLost = useCallback<FaceLost>(
    (address, failure, kind) => {
      const lost = kind === FACE_KIND_LOST.ATTACHMENT ? attachmentLost : avatarLost;
      lost(address, { media: PICTURE_MEDIA.IMAGE, failure, renews: false });
    },
    [attachmentLost, avatarLost],
  );

  return <FaceLostProvider lost={faceLost}>{children}</FaceLostProvider>;
}
