import { dataUrlMediaType, type FileChip, pictureFileName } from "@repo/features/attachment-model";
import { githubImageOf } from "@repo/features/github-image";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { ProviderMark } from "@repo/ui";
import { PICTURE_STATE, type PictureRead } from "@repo/ui/picture-read";
import { useQueries } from "@tanstack/react-query";
import { type ReactNode, useMemo } from "react";
import { useDrawnDark } from "../drawn-dark.js";
import { type RenderingPicture, renderingPictures } from "../github-rendering.js";
import { AttachmentViewer, type ViewerAction } from "./attachment-viewer.js";
import { type GitHubPictureScope, githubPictureQuery } from "./pull-request-pictures.js";
import { useOpenLink } from "./use-open-link.js";

const OPEN_ON_GITHUB = "Open on GitHub";

function picturesOf(html: string, dark: boolean): readonly RenderingPicture[] {
  const seen = new Set<string>();

  return renderingPictures(html, dark).filter(({ src }) => {
    if (seen.has(src) || githubImageOf(src) === undefined) return false;
    seen.add(src);

    return true;
  });
}

function heldFiles(
  pictures: readonly RenderingPicture[],
  reads: readonly (PictureRead | undefined)[],
): readonly { readonly src: string; readonly original: string; readonly file: FileChip }[] {
  return pictures.flatMap(({ src, original, alt }, index) => {
    const state = reads[index];

    if (state?.kind !== PICTURE_STATE.READY) return [];
    const mediaType = dataUrlMediaType(state.url);
    const file = { name: pictureFileName(alt, mediaType), mediaType, url: state.url };

    return [{ src, original, file }];
  });
}

export function EntryViewer({
  scope,
  html,
  src,
  onSrc,
  onClose,
}: {
  scope: GitHubPictureScope;
  html: string;
  src: string;
  onSrc: (src: string) => void;
  onClose: () => void;
}): ReactNode {
  const openLink = useOpenLink();
  const dark = useDrawnDark();
  const pictures = useMemo(() => picturesOf(html, dark), [html, dark]);

  const reads = useQueries({
    queries: pictures.map(({ src }) => githubPictureQuery(scope, src)),
    combine: (results) => results.map((result) => result.data),
  });

  const files = heldFiles(pictures, reads);
  const at = files.findIndex((each) => each.src === src);

  const action: ViewerAction = {
    label: OPEN_ON_GITHUB,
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
