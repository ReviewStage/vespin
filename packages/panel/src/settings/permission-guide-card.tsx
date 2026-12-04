import { PRODUCT_NAME } from "@repo/features/product-name";
import { ACT_KIND } from "@repo/host/acts";
import { PermissionGuide, SettingsSection } from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { useEffect } from "react";
import { pressMutation } from "../act-mutations.js";
import {
  ComputerUsePermissionRows,
  GUIDED_GRANTS,
  useComputerUseStatus,
} from "./computer-use-section.js";
import { usePermissionArt } from "./permission-art.js";

export function PermissionGuideCard(): React.JSX.Element {
  const art = usePermissionArt();
  const { mutate: closeGuide } = useMutation(pressMutation(ACT_KIND.PERMISSION_GUIDE_CLOSE));
  const { mutate: dragIcon } = useMutation(pressMutation(ACT_KIND.PERMISSION_GUIDE_DRAG));
  const { fresh } = useComputerUseStatus(true);
  const permissions = fresh?.permissions;

  const allGranted =
    permissions !== undefined && GUIDED_GRANTS.every((grant) => permissions[grant.key]);

  useEffect(() => {
    if (allGranted) closeGuide();
  }, [allGranted, closeGuide]);

  return (
    <PermissionGuide
      appName={PRODUCT_NAME}
      appIcon={art.appIcon}
      onDragIcon={() => dragIcon()}
      onClose={() => closeGuide()}
    >
      <SettingsSection>
        <ComputerUsePermissionRows />
      </SettingsSection>
    </PermissionGuide>
  );
}
