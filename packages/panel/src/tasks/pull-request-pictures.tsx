import type { FileChip } from "@repo/features/attachment-model";
import { githubImageOf } from "@repo/features/github-image";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { ACT_KIND } from "@repo/host/acts";
import { ProviderMark, SKELETON_KIND, Skeleton } from "@repo/ui";
import { type RenderingPicture, renderingPictures } from "@repo/ui/github-rendering";
import { PICTURE_STATE, type PictureRead, usePicture } from "@repo/ui/picture-read";
import { useQueries } from "@tanstack/react-query";
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { askAct } from "../act.js";
import { useDrawnDark } from "../drawn-dark.js";
import { pictureUnread } from "../failure-report.js";
import { PictureBlock } from "../picture-block.js";
import { nestedPictureQuery } from "../picture-query.js";
import { AttachmentViewer, type ViewerAction } from "./attachment-viewer.js";
import {
  type GitHubPictureDrawer,
  GitHubPictureLink,
  type GitHubPictureWritten,
} from "./transcript-blocks.js";
import { useOpenLink } from "./use-open-link.js";

const PICTURE_WORDS = {
  OPEN_ON_GITHUB: "Open on GitHub",
  UNNAMED: "Picture",
} as const;

export type GitHubPictureScope =
  | { readonly workspaceId: string; readonly repository: string }
  | { readonly agentId: string };

interface EntryViewerDoor {
  readonly open: (scope: GitHubPictureScope, src: string) => void;
}

const EntryViewerContext = createContext<EntryViewerDoor | undefined>(undefined);

export function githubPictureQuery(scope: GitHubPictureScope, src: string) {
  if ("agentId" in scope) {
    return nestedPictureQuery([scope.agentId], src, (address) =>
      askAct(ACT_KIND.AGENTS_GITHUB_IMAGE, { agentId: scope.agentId, src: address }),
    );
  }

  const { workspaceId, repository } = scope;

  return nestedPictureQuery([workspaceId, repository], src, (address) =>
    askAct(ACT_KIND.PULL_REQUESTS_GITHUB_IMAGE, { workspaceId, repository, src: address }),
  );
}

function picturesOf(html: string, dark: boolean): readonly RenderingPicture[] {
  const seen = new Set<string>();

  return renderingPictures(html, dark).filter(({ src }) => {
    if (seen.has(src) || githubImageOf(src) === undefined) return false;
    seen.add(src);

    return true;
  });
}

function viewerName(alt: string, mediaType: string): string {
  const words = alt.trim() === "" ? PICTURE_WORDS.UNNAMED : alt.trim();
  const extension = mediaType.slice(mediaType.indexOf("/") + 1).replace(/\+.*$/u, "");

  return `${words.replaceAll(/[/\\:]/gu, "-")}.${extension}`;
}

function mediaTypeOf(url: string): string {
  return /^data:([^;,]+)/u.exec(url)?.[1] ?? "application/octet-stream";
}

function heldFiles(
  pictures: readonly RenderingPicture[],
  reads: readonly (PictureRead | undefined)[],
): readonly { readonly src: string; readonly original: string; readonly file: FileChip }[] {
  return pictures.flatMap(({ src, original, alt }, index) => {
    const state = reads[index];

    if (state?.kind !== PICTURE_STATE.READY) return [];
    const mediaType = mediaTypeOf(state.url);
    const file = { name: viewerName(alt, mediaType), mediaType, url: state.url };

    return [{ src, original, file }];
  });
}

function EntryViewer({
  scope,
  pictures,
  src,
  onSrc,
  onClose,
}: {
  scope: GitHubPictureScope;
  pictures: readonly RenderingPicture[];
  src: string;
  onSrc: (src: string) => void;
  onClose: () => void;
}): ReactNode {
  const openLink = useOpenLink();

  const reads = useQueries({
    queries: pictures.map(({ src }) => githubPictureQuery(scope, src)),
    combine: (results) => results.map((result) => result.data),
  });

  const files = heldFiles(pictures, reads);
  const at = files.findIndex((each) => each.src === src);

  const action: ViewerAction = {
    label: PICTURE_WORDS.OPEN_ON_GITHUB,
    icon: <ProviderMark provider={INTEGRATION_PROVIDER.GITHUB} />,
    address: (file) => files.find((each) => each.file === file)?.original,
    onOpen: openLink,
  };

  return at < 0 ? null : (
    <AttachmentViewer
      files={files.map((each) => each.file)}
      at={at}
      onAt={(next) => {
        const shown = files[next];

        if (shown !== undefined) onSrc(shown.src);
      }}
      onClose={onClose}
      action={action}
    />
  );
}

export function EntryPictures({
  html,
  children,
}: {
  html: string;
  children: ReactNode;
}): React.JSX.Element {
  const dark = useDrawnDark();
  const pictures = useMemo(() => picturesOf(html, dark), [html, dark]);

  const [viewing, setViewing] = useState<{
    readonly scope: GitHubPictureScope;
    readonly src: string;
  }>();

  const door = useMemo<EntryViewerDoor>(
    () => ({ open: (scope, src) => setViewing({ scope, src }) }),
    [],
  );

  return (
    <EntryViewerContext value={door}>
      {children}
      {viewing === undefined ? null : (
        <EntryViewer
          scope={viewing.scope}
          pictures={pictures}
          src={viewing.src}
          onSrc={(src) => setViewing({ scope: viewing.scope, src })}
          onClose={() => setViewing(undefined)}
        />
      )}
    </EntryViewerContext>
  );
}

function writtenAspect(written: GitHubPictureWritten): string | undefined {
  return written.width === undefined || written.height === undefined
    ? undefined
    : `${written.width} / ${written.height}`;
}

function GitHubPicture({
  scope,
  src,
  alt,
  inline,
  written,
}: {
  scope: GitHubPictureScope;
  src: string;
  alt: string;
  inline: boolean;
  written: GitHubPictureWritten;
}): React.JSX.Element {
  const state = usePicture(githubPictureQuery(scope, src), pictureUnread);
  const door = useContext(EntryViewerContext);

  if (state.kind === PICTURE_STATE.MISSING || (inline && state.kind === PICTURE_STATE.FAILED)) {
    return <GitHubPictureLink src={src} alt={alt} />;
  }

  if (!inline) {
    const open = door === undefined ? undefined : () => door.open(scope, src);

    return <PictureBlock state={state} alt={alt} caption={undefined} onOpen={open} />;
  }

  const heightOnly = written.height !== undefined && written.width === undefined;
  const aspect = writtenAspect(written);

  return state.kind === PICTURE_STATE.READY ? (
    <img
      className={`inline-block max-w-full rounded-ui-6 align-middle${heightOnly ? "" : " h-auto"}`}
      src={state.url}
      alt={alt}
      width={written.width}
      height={written.height}
      style={{ aspectRatio: aspect, verticalAlign: written.align }}
    />
  ) : (
    <PictureSkeleton alt={alt} written={written} />
  );
}

function PictureSkeleton({
  alt,
  written,
}: {
  alt: string;
  written: GitHubPictureWritten;
}): React.JSX.Element {
  const aspect = writtenAspect(written);

  return (
    <span
      className="pull-request-picture-skeleton"
      role="img"
      aria-label={alt}
      style={
        aspect === undefined
          ? { width: written.width, height: written.height }
          : { width: written.width, aspectRatio: aspect }
      }
    >
      <Skeleton kind={SKELETON_KIND.BLOCK} />
    </span>
  );
}

export function usePictureDrawer(scope: GitHubPictureScope): GitHubPictureDrawer {
  return useCallback(
    (src, alt, inline, written) =>
      githubImageOf(src) === undefined ? undefined : (
        <GitHubPicture scope={scope} src={src} alt={alt} inline={inline} written={written} />
      ),
    [scope],
  );
}
