import { SURFACE_KIND } from "@repo/features/surface-open";
import { useMemo } from "react";
import { AdminOpenProvider } from "../admin/admin-open.js";
import { AdminPlace } from "../admin/admin-place.js";
import { AdminPlaceFrameProvider } from "../admin/chrome/page-header.js";
import { ADMIN_PAGE, type AdminView } from "../admin/routing.js";
import { FIND_PAGE, PageFind } from "../find-in-tab.js";
import { PlaceholderScope } from "../placeholder-scope.js";
import { adminFrame } from "./admin-frame.js";

const ADMIN_SURFACES = [SURFACE_KIND.ADMIN] as const;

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
  const subject = adminViewKey(view);
  const open = useMemo(() => ({ subject, shown }), [subject, shown]);

  return (
    <AdminPlaceFrameProvider value={adminFrame(phoneBack, view, onOpen, onBack)}>
      <PageFind page={FIND_PAGE.ADMIN} at={subject} active={shown}>
        <PlaceholderScope surfaces={ADMIN_SURFACES}>
          <AdminOpenProvider value={open}>
            <AdminPlace view={view} onOpen={onOpen} />
          </AdminOpenProvider>
        </PlaceholderScope>
      </PageFind>
    </AdminPlaceFrameProvider>
  );
}
