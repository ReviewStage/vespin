import { LANDING_PRELOAD_META } from "./landing-preload-meta";

const DRAWS_INBOX_ON_LANDING = /^\/[^/]+\/inbox(?:\/|$)/u;

function preloadModules(meta: string): void {
  const listed = document.querySelector<HTMLMetaElement>(`meta[name="${meta}"]`)?.content ?? "";

  for (const href of listed.split(" ").filter((address) => address !== "")) {
    const link = document.createElement("link");
    link.rel = "modulepreload";
    link.crossOrigin = "";
    link.href = href;
    document.head.append(link);
  }
}

export function preloadForLanding(pathname: string): void {
  if (DRAWS_INBOX_ON_LANDING.test(pathname)) preloadModules(LANDING_PRELOAD_META.INBOX);
}
