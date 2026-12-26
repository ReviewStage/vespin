import { useAdminSignOut } from "../admin-queries.js";
import { type AdminReadArms, type AdminScreenShell, adminReadView } from "../admin-read-view.js";
import { AdminPage } from "./page-header.js";
import { PageSkeleton } from "./page-skeleton.js";

export function AdminReadPage<T>({
  read,
  gate,
  failure,
  title,
  note,
  controls,
  account,
  onSignOut,
  frame,
  sections,
}: AdminScreenShell &
  Pick<AdminReadArms<T>, "read" | "gate" | "failure"> & {
    readonly title: string;
    readonly note: string;
    readonly controls: React.ReactNode;
    readonly sections: (data: T | undefined) => React.JSX.Element;
  }): React.JSX.Element {
  const withdraw = useAdminSignOut(onSignOut);
  const page = { title, note, controls };

  return adminReadView({
    read,
    gate,
    email: account?.email,
    onSignOut: () => withdraw.mutate(),
    failure,
    loading: () => frame(<PageSkeleton {...page}>{sections(undefined)}</PageSkeleton>),
    failed: (error) => frame(<AdminPage {...page}>{error}</AdminPage>),
    ready: (data, refreshed) => frame(<AdminPage {...page}>{refreshed(sections(data))}</AdminPage>),
  });
}
