import { DESKTOP_DOWNLOAD_URL } from "@repo/features/desktop-download";
import { startSiteAnalytics } from "./analytics";
import { DownloadThanksPage } from "./DownloadThanksPage";
import { mountPrerenderedPage } from "./mount-page";
import "./styles.css";

startSiteAnalytics();

mountPrerenderedPage(<DownloadThanksPage />);

window.addEventListener("load", () => window.location.assign(DESKTOP_DOWNLOAD_URL), { once: true });
