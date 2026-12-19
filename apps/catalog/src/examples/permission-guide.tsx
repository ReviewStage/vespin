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
              standing={PERMISSION_STANDING.ASK}
              onGrant={() => undefined}
            />
            <PermissionRow
              mark={<PermissionMark glyph={<FullDiskAccessIcon />} />}
              label="Full Disk Access"
              standing={PERMISSION_STANDING.ALLOWED}
            />
            <PermissionRow
              mark={<PermissionMark glyph={<ScreenRecordingIcon />} />}
              label="Screen Recording"
              standing={PERMISSION_STANDING.ASK}
              onGrant={() => undefined}
            />
            <PermissionRow
              mark={<PermissionMark glyph={<AccessibilityIcon />} />}
              label="Accessibility"
              standing={PERMISSION_STANDING.ASK}
              onGrant={() => undefined}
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
