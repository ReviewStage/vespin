import { fileURLToPath } from "node:url";
import { PANEL_ASSET_BASE } from "@repo/features/link-home";
import { PAGE_IN_MAC_APP_PATH } from "@repo/features/page-frame";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { demoPages } from "./scripts/demo-pages";
import { inlineBootScripts } from "./scripts/inline-boot-scripts";
import { panelBuild } from "./scripts/panel-build";
import { panelPreload } from "./scripts/panel-preload";
import { siteMarkdown } from "./scripts/site-markdown";
import { skewProtection } from "./scripts/skew-protection";
import { vendorChunks } from "./scripts/vendor-chunks";

const resolveEntry = (path: string) => fileURLToPath(new URL(path, import.meta.url));

const WEB_DEPLOYMENT_DEFINES = {
  WEB_DEPLOYMENT: JSON.stringify(process.env.VERCEL_ENV ?? ""),
  WEB_SENTRY_DSN: JSON.stringify(process.env.SENTRY_DSN ?? ""),
};

const PUBLIC_ENV_PREFIX = "VITE_POSTHOG_";

const SKEW_PROTECTED_DEPLOYMENT =
  process.env.VERCEL_SKEW_PROTECTION_ENABLED === "1" ? process.env.VERCEL_DEPLOYMENT_ID : undefined;

function pageInMacAppAtCleanPath(): Plugin {
  return {
    name: "page-in-mac-app-at-clean-path",
    configureServer(server) {
      server.middlewares.use((request, _response, next) => {
        const url = new URL(request.url ?? "/", "http://localhost");

        if (url.pathname === PAGE_IN_MAC_APP_PATH)
          request.url = `${url.pathname}.html${url.search}`;
        next();
      });
    },
  };
}

export default defineConfig({
  define: WEB_DEPLOYMENT_DEFINES,
  envPrefix: PUBLIC_ENV_PREFIX,
  plugins: [
    react(),
    tailwindcss(),
    ...panelBuild(PANEL_ASSET_BASE),
    siteMarkdown(),
    pageInMacAppAtCleanPath(),
    demoPages(),
    inlineBootScripts(),
    vendorChunks(),
    panelPreload(),
    skewProtection({
      deployment: SKEW_PROTECTED_DEPLOYMENT,
      commit: process.env.VERCEL_GIT_COMMIT_SHA,
    }),
  ],
  build: {
    reportCompressedSize: false,
    rolldownOptions: {
      input: {
        main: resolveEntry("./index.html"),
        about: resolveEntry("./about.html"),
        privacy: resolveEntry("./privacy.html"),
        changelog: resolveEntry("./changelog.html"),
        guides: resolveEntry("./guides.html"),
        "sign-in": resolveEntry("./sign-in.html"),
        consent: resolveEntry("./consent.html"),
        "github-installed": resolveEntry("./github-installed.html"),
        "integration-connected": resolveEntry("./integration-connected.html"),
        admin: resolveEntry("./admin.html"),
        "connect-github": resolveEntry("./connect-github.html"),
        "accept-invitation": resolveEntry("./accept-invitation.html"),
        "desktop-session": resolveEntry("./desktop-session.html"),
        app: resolveEntry("./app.html"),
        demo: resolveEntry("./demo.html"),
        "404": resolveEntry("./404.html"),
      },
    },
  },
});
