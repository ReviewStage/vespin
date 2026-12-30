import { startSiteAnalytics } from "./analytics";
import { LlmInfoPage } from "./LlmInfoPage";
import { mountPrerenderedPage } from "./mount-page";
import "./styles.css";

startSiteAnalytics();

mountPrerenderedPage(<LlmInfoPage />);
