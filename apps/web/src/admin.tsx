import { RUN_PROFILE } from "@repo/host/app-state";
import { AdminDashboard } from "./AdminDashboard";
import { followAppTheme } from "./admin/admin-appearance";
import "./admin.css";
import { developmentFixtureProfile } from "./app/web-fixture";
import { mountPrerenderedPage } from "./mount-page";

followAppTheme();

if (import.meta.env.DEV && developmentFixtureProfile(location.search) === RUN_PROFILE.ADMIN) {
  void import("@repo/panel/admin/admin-fixture").then(({ ADMIN_FIXTURE }) =>
    mountPrerenderedPage(<AdminDashboard fixture={ADMIN_FIXTURE} />),
  );
} else {
  mountPrerenderedPage(<AdminDashboard />);
}
