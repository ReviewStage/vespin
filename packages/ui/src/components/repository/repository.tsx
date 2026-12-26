import { Fragment, useRef, useState } from "react";
import { ICON_SIZE } from "../../icons/icon-size.js";
import { FolderXIcon, GLYPH } from "../../icons/icons.js";
import { AVATAR_OUTLINE, AVATAR_SIZE, Avatar, type AvatarSize } from "../avatar/avatar.js";
import { Badge } from "../badge/badge.js";
import { GLYPH_INK, GlyphSlot } from "../glyph-slot/glyph-slot.js";
import { HoverCard, HoverCardHead } from "../hover-card/hover-card.js";
import { OneLine } from "../one-line/one-line.js";
import { SCROLL_SIZE, ScrollArea } from "../scroll-area/scroll-area.js";
import type { MenuRow } from "../searchable-menu/searchable-menu.js";
import { SettingsRowMark } from "../settings-row/settings-row.js";
import { Tooltip } from "../tooltip/hint.js";
import {
  VIRTUAL_ROWS_ANCHOR,
  type VirtualRowPlace,
  VirtualRows,
} from "../virtual-rows/virtual-rows.js";

const NO_REPOSITORY = "No repository";

export type RepositoryPictures = ((repository: string) => string) | undefined;

const TOKEN_LABEL = "Token";

const LINE_PX = 24;

export interface RepositoryRowMarks {
  readonly token?: boolean | undefined;
}

export function RepositoryPicture({
  repository,
  pictures,
  size = AVATAR_SIZE.INLINE,
}: {
  repository: string;
  pictures: RepositoryPictures;
  size?: AvatarSize;
}): React.ReactNode {
  const [failedUrl, setFailedUrl] = useState<string | undefined>(undefined);
  const url = pictures?.(repository);

  if (url === undefined || url === failedUrl) return <GLYPH.REPOSITORY />;

  return (
    <Avatar
      name=""
      src={url}
      size={size}
      outline={AVATAR_OUTLINE.TILE}
      decorative
      edged
      blank
      lazy
      onFail={() => setFailedUrl(url)}
    />
  );
}

export function NoRepositoryGlyph(): React.JSX.Element {
  return <FolderXIcon />;
}

export function RepositoryRowMark({
  repository,
  pictures,
}: {
  repository: string | null;
  pictures: RepositoryPictures;
}): React.JSX.Element {
  return (
    <SettingsRowMark>
      {repository === null ? (
        <NoRepositoryGlyph />
      ) : (
        <RepositoryPicture repository={repository} pictures={pictures} size={AVATAR_SIZE.ROW} />
      )}
    </SettingsRowMark>
  );
}

export function RepositoryName({
  repository,
  label,
  pictures,
}: {
  repository: string | null;
  label?: string | undefined;
  pictures: RepositoryPictures;
}): React.JSX.Element {
  const words = repository === null ? NO_REPOSITORY : (label ?? drawnParts(repository).name);

  return (
    <span className="ui-repository-name inline-flex min-w-0 items-center gap-icon-gap">
      <GlyphSlot ink={GLYPH_INK.INHERIT} size={ICON_SIZE.MEDIUM}>
        {repository === null ? (
          <NoRepositoryGlyph />
        ) : (
          <RepositoryPicture repository={repository} pictures={pictures} />
        )}
      </GlyphSlot>
      <OneLine
        hint={
          repository === null
            ? undefined
            : (line, clipped) => (
                <Tooltip label={clipped || words !== repository ? repository : undefined}>
                  {line}
                </Tooltip>
              )
        }
      >
        {words}
      </OneLine>
    </span>
  );
}

function drawnParts(repository: string) {
  const slash = repository.indexOf("/");

  return slash <= 0
    ? { owner: undefined, name: repository.slice(slash + 1) }
    : { owner: repository.slice(0, slash), name: repository.slice(slash + 1) };
}

export function RepositoryCard({
  repository,
  pictures,
}: {
  repository: string;
  pictures: RepositoryPictures;
}): React.JSX.Element {
  const { owner, name } = drawnParts(repository);

  return (
    <HoverCard data-repository-card="">
      <HoverCardHead
        glyph={
          <RepositoryPicture repository={repository} pictures={pictures} size={AVATAR_SIZE.GLYPH} />
        }
        name={name}
        sub={owner}
      />
    </HoverCard>
  );
}

export function repositoryMenuRow(
  repository: string,
  pictures: RepositoryPictures,
  marks: RepositoryRowMarks = {},
): MenuRow {
  const { owner, name } = drawnParts(repository);
  const badges = marks.token === true ? [TOKEN_LABEL] : [];

  return {
    id: repository,
    label: name,
    detail:
      badges.length === 0 ? (
        owner
      ) : (
        <>
          {owner}
          {badges.map((badge) => (
            <Fragment key={badge}>
              {" "}
              <Badge>{badge}</Badge>
            </Fragment>
          ))}
        </>
      ),
    terms: [repository],
    icon: <RepositoryPicture repository={repository} pictures={pictures} />,
  };
}

export interface RepositoryLineEntry {
  readonly repository: string;
  readonly token?: boolean | undefined;
}

function RepositoryLine({
  entry,
  pictures,
  place,
}: {
  entry: RepositoryLineEntry;
  pictures: RepositoryPictures;
  place: VirtualRowPlace;
}): React.JSX.Element {
  return (
    <li
      {...place}
      className="ui-repository-line flex h-ui-24 min-w-0 items-center gap-icon-gap text-body"
    >
      <RepositoryName repository={entry.repository} label={entry.repository} pictures={pictures} />
      {entry.token === true ? <Badge>{TOKEN_LABEL}</Badge> : null}
    </li>
  );
}

export function RepositoryLines({
  repositories,
  label,
  pictures,
}: {
  repositories: readonly RepositoryLineEntry[];
  label: string;
  pictures: RepositoryPictures;
}): React.JSX.Element {
  const scroller = useRef<HTMLDivElement | null>(null);
  const keys = repositories.map(({ repository }) => repository);

  return (
    <div className="ui-repository-lines flex min-w-0 max-h-repository-lines flex-col">
      <ScrollArea ref={scroller} size={SCROLL_SIZE.CONTENT}>
        <div className="min-w-0">
          <VirtualRows
            scroller={scroller}
            keys={keys}
            estimate={LINE_PX}
            anchor={VIRTUAL_ROWS_ANCHOR.START}
            listItems
            aria-label={label}
          >
            {(index, place) => {
              const entry = repositories[index];

              return entry === undefined ? null : (
                <RepositoryLine entry={entry} pictures={pictures} place={place} />
              );
            }}
          </VirtualRows>
        </div>
      </ScrollArea>
    </div>
  );
}
