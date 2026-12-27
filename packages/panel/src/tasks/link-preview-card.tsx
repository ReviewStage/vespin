import { linkPreviewRouteOf } from "@repo/features/link-preview-route";
import type { LinkPreview, LinkPreviewPicture } from "@repo/features/link-preview-wire";
import { siteName } from "@repo/features/turn-rows";
import { ACT_KIND } from "@repo/host/acts";
import {
  HOVER_CARD_ROW_LOOK,
  HoverCard,
  HoverCardHead,
  HoverCardNote,
  HoverCardRow,
  HoverCardSkeleton,
  PageThumb,
  useMinute,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { cutText } from "@repo/wire";
import { queryOptions, useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { askAct } from "../act.js";
import { QUERY_ROOT } from "../query-keys.js";
import { Time } from "../time.js";

const PREVIEW_KEPT_MS = {
  PREVIEW: 10 * 60_000,
  NONE: 30_000,
} as const;

const ADDRESS_MAX_CHARS = 300;

const SECURE_SCHEME = /^https:\/\//iu;

function addressOf(href: string): string {
  return cutText(href.replace(SECURE_SCHEME, ""), ADDRESS_MAX_CHARS);
}

function AddressRow({ href }: { href: string }): React.JSX.Element {
  return <HoverCardRow look={HOVER_CARD_ROW_LOOK.DETAIL} glyph={null} label={addressOf(href)} />;
}

const linkPreviewQuery = (href: string) =>
  queryOptions({
    queryKey: [QUERY_ROOT.LINK_PREVIEW, href],
    queryFn: () => askAct(ACT_KIND.TASKS_LINK_PREVIEW, { url: href }),
    staleTime: (query) =>
      query.state.data !== undefined && "preview" in query.state.data
        ? PREVIEW_KEPT_MS.PREVIEW
        : PREVIEW_KEPT_MS.NONE,
    retry: false,
  });

function dataUrlOf(picture: LinkPreviewPicture): string {
  return `data:${picture.type};base64,${picture.base64}`;
}

const FACT_JOIN = " · ";

function PreviewSub({ preview }: { preview: LinkPreview }): ReactNode {
  const now = useMinute();
  const facts = preview.facts ?? [];

  if (facts.length === 0 && preview.at === undefined) return undefined;

  return (
    <span>
      {facts.join(FACT_JOIN)}
      {preview.at === undefined ? null : (
        <>
          {facts.length === 0 ? null : FACT_JOIN}
          <Time at={preview.at} now={now} hint={false} />
        </>
      )}
    </span>
  );
}

function ReadPreviewCard({
  preview,
  href,
  glyph,
  name,
}: {
  preview: LinkPreview;
  href: string;
  glyph: ReactNode;
  name: string;
}): React.JSX.Element {
  const sub = <PreviewSub preview={preview} />;
  const said = preview.facts !== undefined || preview.at !== undefined;
  const place = preview.connected === true ? null : <AddressRow href={href} />;

  return (
    <HoverCard data-link-preview="" data-link-preview-state="read">
      <ReplayPrivate>
        <HoverCardHead glyph={glyph} name={preview.title ?? name} sub={said ? sub : undefined} />
        {said ? null : place}
        {preview.description === undefined ? null : (
          <HoverCardNote excerpt={said}>{preview.description}</HoverCardNote>
        )}
        {preview.image === undefined ? null : <PageThumb image={dataUrlOf(preview.image)} />}
        {said ? place : null}
      </ReplayPrivate>
    </HoverCard>
  );
}

function iconOf(preview: LinkPreview, fallback: ReactNode): ReactNode {
  return preview.icon === undefined ? (
    fallback
  ) : (
    <img src={dataUrlOf(preview.icon)} alt="" draggable={false} />
  );
}

export function LinkPreviewCard({
  href,
  title,
}: {
  href: string;
  title?: string | undefined;
}): React.JSX.Element {
  const name = title ?? siteName(href) ?? href;
  const { data, isPending } = useQuery(linkPreviewQuery(href));
  const globe = <GLYPH.WEBSITE />;

  if (isPending) {
    return <HoverCardSkeleton glyph={globe} name={name} notes={2} data-link-preview="" />;
  }

  if (data === undefined || !("preview" in data)) {
    return (
      <HoverCard data-link-preview="" data-link-preview-state="none">
        <HoverCardHead glyph={globe} name={name} />
        <AddressRow href={href} />
      </HoverCard>
    );
  }

  return (
    <ReadPreviewCard
      preview={data.preview}
      href={href}
      glyph={iconOf(data.preview, globe)}
      name={name}
    />
  );
}

export function LinkChipCard({
  href,
  glyph,
  name,
  fallback,
}: {
  href: string;
  glyph: ReactNode;
  name: string;
  fallback: ReactNode;
}): ReactNode {
  const route = linkPreviewRouteOf(href);

  const { data, isPending } = useQuery({
    ...linkPreviewQuery(href),
    enabled: route !== undefined,
  });

  if (route === undefined) return fallback;

  if (isPending) {
    return <HoverCardSkeleton glyph={glyph} name={name} notes={2} data-link-preview="" />;
  }

  if (data === undefined || !("preview" in data) || data.preview.connected !== true) {
    return fallback;
  }

  return <ReadPreviewCard preview={data.preview} href={href} glyph={glyph} name={name} />;
}
