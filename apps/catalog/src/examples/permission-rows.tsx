import {
  AccessibilityIcon,
  FullDiskAccessIcon,
  NotificationsIcon,
  PERMISSION_STANDING,
  PermissionMark,
  PermissionRow,
  type PermissionStanding,
  ScreenRecordingIcon,
  SettingsSection,
} from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function AskedRow({
  glyph,
  label,
}: {
  glyph: React.JSX.Element;
  label: string;
}): React.JSX.Element {
  const [standing, setStanding] = useState<PermissionStanding>(PERMISSION_STANDING.ASK);

  return (
    <PermissionRow
      mark={<PermissionMark glyph={glyph} />}
      label={label}
      standing={standing}
      onGrant={() => setStanding(PERMISSION_STANDING.ALLOWED)}
    />
  );
}

function PermissionRows(): React.JSX.Element {
  return (
    <CatalogSection id="permission-rows" title="Permissions macOS grants">
      <div className="catalog-column">
        <SettingsSection title="Permissions">
          <PermissionRow
            mark={<PermissionMark glyph={<NotificationsIcon />} />}
            label="Notifications"
            standing={PERMISSION_STANDING.ALLOWED}
          />
          <AskedRow glyph={<FullDiskAccessIcon />} label="Full Disk Access" />
          <AskedRow glyph={<ScreenRecordingIcon />} label="Screen Recording" />
          <PermissionRow
            mark={<PermissionMark glyph={<AccessibilityIcon />} />}
            label="Accessibility"
            standing={PERMISSION_STANDING.UNKNOWN}
          />
        </SettingsSection>
      </div>
    </CatalogSection>
  );
}

export const PERMISSION_ROWS_EXAMPLE: Example = {
  id: "permission-rows",
  title: "Permission rows",
  Render: PermissionRows,
};
