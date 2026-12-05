import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  AccessibilityIcon,
  FullDiskAccessIcon,
  NotificationsIcon,
  PERMISSION_STANDING,
  PermissionGuide,
  PermissionMark,
  PermissionRow,
  ScreenRecordingIcon,
  SettingsSection,
} from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const APP_ICON =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><rect width='64' height='64' rx='14' fill='%23e8833a'/></svg>";

function PermissionGuideExample(): React.JSX.Element {
  return (
    <CatalogSection id="permission-guide" title="The guide beside System Settings">
      <div className="catalog-column">
        <PermissionGuide
          appName={PRODUCT_NAME}
          appIcon={APP_ICON}
          onDragIcon={() => undefined}
          onClose={() => undefined}
        >
          <SettingsSection>
            <PermissionRow
              mark={<PermissionMark glyph={<NotificationsIcon />} />}
              label="Notifications"
              purpose="To tell you when an agent finishes or a command waits on you."
              standing={PERMISSION_STANDING.ASK}
              onGrant={() => undefined}
              onOpenSettings={() => undefined}
            />
            <PermissionRow
              mark={<PermissionMark glyph={<FullDiskAccessIcon />} />}
              label="Full Disk Access"
              purpose="To let agents on this Mac open files in protected folders without asking each time."
              standing={PERMISSION_STANDING.ALLOWED}
              onOpenSettings={() => undefined}
            />
            <PermissionRow
              mark={<PermissionMark glyph={<ScreenRecordingIcon />} />}
              label="Screen Recording"
              purpose="To let agents see the windows of the apps you allow."
              standing={PERMISSION_STANDING.ASK}
              onGrant={() => undefined}
            />
            <PermissionRow
              mark={<PermissionMark glyph={<AccessibilityIcon />} />}
              label="Accessibility"
              purpose="To let agents click and type in the apps you allow."
              standing={PERMISSION_STANDING.ASK}
              onGrant={() => undefined}
              onOpenSettings={() => undefined}
            />
          </SettingsSection>
        </PermissionGuide>
      </div>
    </CatalogSection>
  );
}

export const PERMISSION_GUIDE_EXAMPLE: Example = {
  id: "permission-guide",
  title: "Permission guide",
  Render: PermissionGuideExample,
};
