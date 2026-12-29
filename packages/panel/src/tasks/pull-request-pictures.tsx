import { githubImageOf } from "@repo/features/github-image";
import { ACT_KIND } from "@repo/host/acts";
import { SKELETON_KIND, Skeleton } from "@repo/ui";
import { PICTURE_STATE, usePicture } from "@repo/ui/picture-read";
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { askAct } from "../act.js";
import { ENTRY_VIEWER } from "../desktop/pages-on-demand.js";
import { pictureUnread } from "../failure-report.js";
import { PictureBlock } from "../picture-block.js";
import { nestedPictureQuery } from "../picture-query.js";
import {
  type GitHubPictureDrawer,
  GitHubPictureLink,
  type GitHubPictureWritten,
} from "./transcript-blocks.js";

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

export function EntryPictures({
  html,
  children,
}: {
  html: string;
  children: ReactNode;
}): React.JSX.Element {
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
        <ENTRY_VIEWER
          scope={viewing.scope}
          html={html}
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
