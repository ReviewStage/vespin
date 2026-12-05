import { PRODUCT_NAME } from "@repo/features/product-name";
import { ACT_KIND } from "@repo/host/acts";
import { NOTIFICATIONS_STATUS } from "@repo/settings/settings-controls";
import { PermissionGuide, SettingsSection } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { actMutation, pressMutation } from "../act-mutations.js";
import { appStateQuery, selectNotifications } from "../use-app-state.js";
import { GUIDED_GRANTS, useComputerUseStatus } from "./computer-use-section.js";
import { usePermissionArt } from "./permission-art.js";
import { SystemPermissionRows } from "./permissions-section.js";

function useFitsWindow(): void {
  const { mutate: fitWindow } = useMutation(actMutation(ACT_KIND.PERMISSION_GUIDE_FIT));

  useEffect(() => {
    const root = document.getElementById("root");

    if (root === null) return;
    const measured = new ResizeObserver(() => fitWindow({ height: root.offsetHeight }));
    measured.observe(root);

    return () => measured.disconnect();
  }, [fitWindow]);
}

export function PermissionGuideCard(): React.JSX.Element {
  const art = usePermissionArt();
  const { mutate: closeGuide } = useMutation(pressMutation(ACT_KIND.PERMISSION_GUIDE_CLOSE));
  const { mutate: dragIcon } = useMutation(pressMutation(ACT_KIND.PERMISSION_GUIDE_DRAG));
  const notifications = useQuery({ ...appStateQuery, select: selectNotifications }).data?.status;
  const { fresh } = useComputerUseStatus(true);
  const permissions = fresh?.permissions;

  const allGranted =
    notifications === NOTIFICATIONS_STATUS.ON &&
    permissions !== undefined &&
    GUIDED_GRANTS.every((grant) => permissions[grant.key]);

  useFitsWindow();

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
        <SystemPermissionRows />
      </SettingsSection>
    </PermissionGuide>
  );
}
