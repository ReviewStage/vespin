import { ADMIN_LINK_SECTION, type AdminLinkSection } from "@repo/features/link-grammar";
import { type NavigateOptions, useNavigate, useRouter } from "@tanstack/react-router";
import { useRoutedExits } from "../places/routed-exits.js";
import {
  ROUTED_PLACE,
  useWindowPlaceAt,
  useWindowPlaceNow,
  type WindowPlace,
  // oxlint-disable-next-line import/no-cycle -- held in tools/oxlint/vespin/cycle-baseline.json
} from "../places/routed-places.js";
import { ADMIN_TAB, type AdminView, adminLinkFields, adminViewOfLink } from "./routing.js";

const ADMIN_OVERVIEW: AdminView = { kind: ADMIN_TAB.DASHBOARD };

function sectionOf(segment: string | undefined): AdminLinkSection | undefined {
  return Object.values(ADMIN_LINK_SECTION).find((section) => section === segment);
}

function navigationTo(view: AdminView, workspace: string): NavigateOptions {
  const fields = adminLinkFields(view);

  if (fields.userId !== undefined) {
    return {
      to: "/$workspace/admin/user/$userId",
      params: { workspace, userId: fields.userId },
    };
  }

  if (fields.workspaceId !== undefined) {
    return {
      to: "/$workspace/admin/workspace/$workspaceId",
      params: { workspace, workspaceId: fields.workspaceId },
    };
  }

  if (fields.day !== undefined) {
    return { to: "/$workspace/admin/day/$day", params: { workspace, day: fields.day } };
  }

  if (fields.section !== undefined) {
    return { to: "/$workspace/admin/$section", params: { workspace, section: fields.section } };
  }

  return { to: "/$workspace/admin", params: { workspace } };
}

export interface AdminRoute {
  readonly open: boolean;
  readonly view: AdminView;
  readonly onOpen: (view?: AdminView, inPlace?: boolean) => void;
  readonly onPreload: () => void;
}

function adminViewAt(here: WindowPlace | undefined): AdminView {
  if (here === undefined) return ADMIN_OVERVIEW;
  const { params } = here;

  return (
    adminViewOfLink({
      section: sectionOf(params.section),
      userId: params.userId,
      workspaceId: params.workspaceId,
      day: params.day,
    }) ?? ADMIN_OVERVIEW
  );
}

export function useAdminView(): AdminView {
  return adminViewAt(useWindowPlaceAt(ROUTED_PLACE.ADMIN));
}

export function useAdminRoute(input: { listedSlug: () => string | undefined }): AdminRoute {
  const exits = useRoutedExits();
  const router = useRouter();
  const navigate = useNavigate();
  const here = useWindowPlaceAt(ROUTED_PLACE.ADMIN);
  const placeNow = useWindowPlaceNow();
  const view = adminViewAt(here);

  const onOpen = (to: AdminView = ADMIN_OVERVIEW, inPlace = false) => {
    const now = placeNow();
    const open = now.place === ROUTED_PLACE.ADMIN;
    const workspace = (open ? now.params.workspace : undefined) ?? input.listedSlug();

    if (workspace === undefined) return;
    const options = navigationTo(to, workspace);

    if (open && router.buildLocation(options).href === router.history.location.href) {
      exits.stay();

      return;
    }

    void navigate({ ...options, replace: inPlace });
  };

  const onPreload = () => {
    const workspace = input.listedSlug();

    if (workspace !== undefined)
      void router.preloadRoute({ to: "/$workspace/admin", params: { workspace } });
  };

  return { open: here !== undefined, view, onOpen, onPreload };
}
