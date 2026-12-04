import { PermissionCoachLayer } from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const APP_ICON =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><rect width='64' height='64' rx='14' fill='%23e8833a'/></svg>";

const PANE = { x: 180, y: 48, width: 320, height: 280 };

const ICON = { x: 600, y: 60, width: 64, height: 64 };

const BANNER = { x: 420, y: 16, width: 344, height: 72 };

function PermissionCoachExample(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="permission-coach-hint" title="The drag hint, before the first drag">
        <div className="catalog-coach-stage">
          <PermissionCoachLayer dim={false} hint={{ from: ICON, to: PANE }} appIcon={APP_ICON} />
        </div>
      </CatalogSection>
      <CatalogSection
        id="permission-coach-drag"
        title="The spotlight on System Settings' list while dragging"
      >
        <div className="catalog-coach-stage">
          <PermissionCoachLayer dim spotlight={PANE} appIcon={APP_ICON} />
        </div>
      </CatalogSection>
      <CatalogSection id="permission-coach-banner" title="The ring on macOS's notification banner">
        <div className="catalog-coach-stage">
          <PermissionCoachLayer dim spotlight={BANNER} appIcon={APP_ICON} />
        </div>
      </CatalogSection>
    </>
  );
}

export const PERMISSION_COACH_EXAMPLE: Example = {
  id: "permission-coach",
  title: "Permission coach",
  Render: PermissionCoachExample,
};
