import { Fragment, useState } from "react";
import { FolderXIcon, GLYPH } from "../../icons/icons.js";
import { AVATAR_OUTLINE, AVATAR_SIZE, Avatar, type AvatarSize } from "../avatar/avatar.js";
import { Badge } from "../badge/badge.js";
import { HoverCard, HoverCardHead } from "../hover-card/hover-card.js";
import type { MenuRow } from "../searchable-menu/searchable-menu.js";
import { SettingsRowMark } from "../settings-row/settings-row.js";

export type RepositoryPictures = ((repository: string) => string) | undefined;

const TOKEN_LABEL = "Token";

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
