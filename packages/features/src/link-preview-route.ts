import { INTEGRATION_PROVIDER, integrationOfHost } from "./integration-wire.js";
import { LINK_SITE, linkSiteOf } from "./link-site.js";

export const LINK_PREVIEW_SOURCE = {
  EMBED: "embed",
  CONNECTION: "connection",
} as const;

export const EMBED_SITE = {
  X: LINK_SITE.X,
  YOUTUBE: LINK_SITE.YOUTUBE,
} as const;

export type EmbedSite = (typeof EMBED_SITE)[keyof typeof EMBED_SITE];

export const CONNECTION_PREVIEW_PROVIDER = {
  LINEAR: INTEGRATION_PROVIDER.LINEAR,
  NOTION: INTEGRATION_PROVIDER.NOTION,
} as const;

export type ConnectionPreviewProvider =
  (typeof CONNECTION_PREVIEW_PROVIDER)[keyof typeof CONNECTION_PREVIEW_PROVIDER];

export type LinkPreviewRoute =
  | { readonly source: typeof LINK_PREVIEW_SOURCE.EMBED; readonly site: EmbedSite }
  | {
      readonly source: typeof LINK_PREVIEW_SOURCE.CONNECTION;
      readonly provider: ConnectionPreviewProvider;
      readonly ref: string;
      readonly home?: string;
    };

const X_POST = /^\/\w{1,15}\/status\/\d{1,25}\/?$/u;

const YOUTUBE_VIDEO_ID = /^[\w-]{11}$/u;

const YOUTUBE_SHORT_HOST = "youtu.be";

const YOUTUBE_VIDEO_STEP = {
  WATCH: "watch",
  SHORTS: "shorts",
  LIVE: "live",
} as const;

const LINEAR_ISSUE_STEP = "issue";

const LINEAR_ISSUE_KEY = /^[A-Za-z][A-Za-z0-9]{0,9}-\d{1,9}$/u;

const NOTION_ID = /(?:^|-)([0-9a-f]{32})$/iu;

const NOTION_DASHED_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

function steps(url: URL): readonly string[] {
  return url.pathname.split("/").filter((step) => step !== "");
}

function youtubeVideoOf(url: URL): string | undefined {
  const [first, second] = steps(url);

  if (url.hostname.toLowerCase() === YOUTUBE_SHORT_HOST) return first;

  if (first === YOUTUBE_VIDEO_STEP.WATCH) return url.searchParams.get("v") ?? undefined;

  return first === YOUTUBE_VIDEO_STEP.SHORTS || first === YOUTUBE_VIDEO_STEP.LIVE
    ? second
    : undefined;
}

function embedRoute(url: URL): LinkPreviewRoute | undefined {
  switch (linkSiteOf(url)) {
    case LINK_SITE.X:
      return X_POST.test(url.pathname)
        ? { source: LINK_PREVIEW_SOURCE.EMBED, site: EMBED_SITE.X }
        : undefined;
    case LINK_SITE.YOUTUBE: {
      const video = youtubeVideoOf(url);

      return video !== undefined && YOUTUBE_VIDEO_ID.test(video)
        ? { source: LINK_PREVIEW_SOURCE.EMBED, site: EMBED_SITE.YOUTUBE }
        : undefined;
    }

    default:
      return undefined;
  }
}

function linearIssueOf(url: URL): { readonly ref: string; readonly home: string } | undefined {
  const [home, step, key] = steps(url);

  return home !== undefined &&
    step === LINEAR_ISSUE_STEP &&
    key !== undefined &&
    LINEAR_ISSUE_KEY.test(key)
    ? { ref: key.toUpperCase(), home: home.toLowerCase() }
    : undefined;
}

function notionPageOf(url: URL): string | undefined {
  const last = steps(url).at(-1);

  if (last === undefined) return undefined;

  if (NOTION_DASHED_ID.test(last)) return last.toLowerCase();
  const id = NOTION_ID.exec(last)?.[1]?.toLowerCase();

  return id === undefined
    ? undefined
    : `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`;
}

function connectionRoute(url: URL): LinkPreviewRoute | undefined {
  switch (integrationOfHost(url.hostname)) {
    case INTEGRATION_PROVIDER.LINEAR: {
      const issue = linearIssueOf(url);

      return issue === undefined
        ? undefined
        : {
            source: LINK_PREVIEW_SOURCE.CONNECTION,
            provider: INTEGRATION_PROVIDER.LINEAR,
            ...issue,
          };
    }

    case INTEGRATION_PROVIDER.NOTION: {
      const ref = notionPageOf(url);

      return ref === undefined
        ? undefined
        : { source: LINK_PREVIEW_SOURCE.CONNECTION, provider: INTEGRATION_PROVIDER.NOTION, ref };
    }

    default:
      return undefined;
  }
}

export function linkPreviewRouteOf(href: string): LinkPreviewRoute | undefined {
  if (!URL.canParse(href)) return undefined;
  const url = new URL(href);

  if (url.protocol !== "https:") return undefined;

  return embedRoute(url) ?? connectionRoute(url);
}
