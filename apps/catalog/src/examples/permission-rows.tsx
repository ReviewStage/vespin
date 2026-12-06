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
  purpose,
}: {
  glyph: React.JSX.Element;
  label: string;
  purpose: string;
}): React.JSX.Element {
  const [standing, setStanding] = useState<PermissionStanding>(PERMISSION_STANDING.ASK);

  return (
    <PermissionRow
      mark={<PermissionMark glyph={glyph} />}
      label={label}
      purpose={purpose}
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
            purpose="To tell you when an agent finishes or a command waits on you."
            standing={PERMISSION_STANDING.ALLOWED}
          />
          <AskedRow
            glyph={<FullDiskAccessIcon />}
            label="Full Disk Access"
            purpose="To let agents on this Mac open files in protected folders without asking each time."
          />
          <AskedRow
            glyph={<ScreenRecordingIcon />}
            label="Screen Recording"
            purpose="To let agents see the windows of the apps you allow."
          />
          <PermissionRow
            mark={<PermissionMark glyph={<AccessibilityIcon />} />}
            label="Accessibility"
            purpose="To let agents click and type in the apps you allow."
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
