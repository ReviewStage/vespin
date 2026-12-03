import { startSiteAnalytics } from "./analytics";
import { GUIDES, GuidesPage } from "./GuidesPage";
import { GUIDES_PATH, guideViewForPath } from "./guides";
import { mountPrerenderedPage } from "./mount-page";
import "./styles.css";

startSiteAnalytics();

const view =
  guideViewForPath(GUIDES, window.location.pathname) ?? guideViewForPath(GUIDES, GUIDES_PATH);

if (view === undefined) throw new Error("The guides have no index");

mountPrerenderedPage(<GuidesPage view={view} />);
