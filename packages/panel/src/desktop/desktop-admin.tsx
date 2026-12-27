import { AdminPlace } from "../admin/admin-place.js";
import { AdminPlaceFrameProvider } from "../admin/chrome/page-header.js";
import { ADMIN_PAGE, type AdminView } from "../admin/routing.js";
import { FIND_PAGE, PageFind } from "../find-in-tab.js";
import { adminFrame } from "./admin-frame.js";

function adminViewKey(view: AdminView): string {
  if (view.kind === ADMIN_PAGE.ACCOUNT) return `account:${view.id}`;

  if (view.kind === ADMIN_PAGE.WORKSPACE) return `workspace:${view.id}`;

  if (view.kind === ADMIN_PAGE.DAY) return `day:${view.day}`;

  return view.kind;
}

export interface DesktopAdminProps {
  readonly phoneBack: React.JSX.Element | null;
  readonly view: AdminView;
  readonly shown: boolean;
  readonly onOpen: (view: AdminView) => void;
  readonly onBack: (view: AdminView) => void;
}

export function DesktopAdmin({
  phoneBack,
  view,
  shown,
  onOpen,
  onBack,
}: DesktopAdminProps): React.JSX.Element {
  return (
    <AdminPlaceFrameProvider value={adminFrame(phoneBack, view, onOpen, onBack)}>
      <PageFind page={FIND_PAGE.ADMIN} at={adminViewKey(view)} active={shown}>
        <AdminPlace view={view} onOpen={onOpen} />
      </PageFind>
    </AdminPlaceFrameProvider>
  );
}
