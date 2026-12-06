import { PermissionCoachLayer } from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const PANE = { x: 180, y: 48, width: 320, height: 280 };

const BANNER = { x: 420, y: 16, width: 344, height: 72 };

function PermissionCoachExample(): React.JSX.Element {
  return (
    <>
      <CatalogSection
        id="permission-coach-drag"
        title="The spotlight on System Settings' list while dragging"
      >
        <div className="catalog-coach-stage">
          <PermissionCoachLayer dim spotlight={PANE} />
        </div>
      </CatalogSection>
      <CatalogSection id="permission-coach-banner" title="The ring on macOS's notification banner">
        <div className="catalog-coach-stage">
          <PermissionCoachLayer dim spotlight={BANNER} />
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
