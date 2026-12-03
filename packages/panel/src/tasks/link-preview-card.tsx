import type { LinkPreviewPicture } from "@repo/features/link-preview-wire";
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
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { cutText } from "@repo/wire";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { askAct } from "../act.js";
import { QUERY_ROOT } from "../query-keys.js";

const PREVIEW_KEPT_MS = {
  PREVIEW: 10 * 60_000,
  NONE: 30_000,
} as const;

const SEPARATOR = " · ";

const ADDRESS_MAX_CHARS = 300;

function addressOf(href: string): string {
  return cutText(href, ADDRESS_MAX_CHARS);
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

function subOf(host: string, site: string | undefined): string {
  if (site === undefined || site.toLowerCase() === host.toLowerCase()) return host;

  return `${site}${SEPARATOR}${host}`;
}

export function LinkPreviewCard({ href }: { href: string }): React.JSX.Element {
  const host = siteName(href) ?? href;
  const { data, isPending } = useQuery(linkPreviewQuery(href));
  const globe = <GLYPH.WEBSITE />;

  if (isPending) {
    return <HoverCardSkeleton glyph={globe} name={host} sub notes={2} data-link-preview="" />;
  }

  if (data === undefined || !("preview" in data)) {
    return (
      <HoverCard data-link-preview="" data-link-preview-state="none">
        <HoverCardHead glyph={globe} name={host} />
        <AddressRow href={href} />
      </HoverCard>
    );
  }

  const { preview } = data;

  const icon =
    preview.icon === undefined ? (
      globe
    ) : (
      <img src={dataUrlOf(preview.icon)} alt="" draggable={false} />
    );

  return (
    <HoverCard data-link-preview="" data-link-preview-state="read">
      <HoverCardHead
        glyph={icon}
        name={preview.title ?? host}
        sub={subOf(host, preview.siteName)}
      />
      <AddressRow href={href} />
      {preview.description === undefined ? null : (
        <HoverCardNote>{preview.description}</HoverCardNote>
      )}
      {preview.image === undefined ? null : <PageThumb image={dataUrlOf(preview.image)} />}
    </HoverCard>
  );
}
