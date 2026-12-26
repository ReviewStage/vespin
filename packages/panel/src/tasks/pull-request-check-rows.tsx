import {
  githubAvatarAt,
  githubAvatarUrl,
  PERSON_PICTURE_PIXELS,
} from "@repo/features/account-picture";
import { CHECK_STATE, type CheckState, type PullRequestCheck } from "@repo/features/agent-wire";
import { CHECK_WORDS } from "@repo/features/pull-request-model";
import { workingTime } from "@repo/features/time-format";
import { TIME_LOOK } from "@repo/features/time-look";
import {
  AVATAR_OUTLINE,
  AVATAR_SIZE,
  Avatar,
  LIST_DENSITY,
  LIST_VARIANT,
  List,
  ListRow,
  VisuallyHidden,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { PICTURE_STATE, usePicture } from "@repo/ui/picture-read";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";
import { pictureUnread } from "../failure-report.js";
import { Time } from "../time.js";
import { CheckGlyph } from "./check-glyph.js";
import { type GitHubPictureScope, githubPictureQuery } from "./pull-request-pictures.js";
import { useOpenLink } from "./use-open-link.js";

const RAN_AT_LEAST_MS = 1_000;

function durationOf(check: PullRequestCheck): string | undefined {
  if (check.startedAt === null || check.completedAt === null) return undefined;
  const ran = check.completedAt - check.startedAt;

  return ran < RAN_AT_LEAST_MS ? undefined : workingTime(ran);
}

function CheckSquare({ name, src }: { name: string; src: string | undefined }): React.JSX.Element {
  return (
    <Avatar
      name={name}
      {...(src === undefined ? {} : { src })}
      glyph={<GLYPH.AGENT />}
      outline={AVATAR_OUTLINE.SQUARE}
      size={AVATAR_SIZE.INLINE}
      tiled
      decorative
    />
  );
}

function ProxiedCheckAvatar({
  pictures,
  name,
  src,
}: {
  pictures: GitHubPictureScope;
  name: string;
  src: string;
}): React.JSX.Element {
  const state = usePicture(githubPictureQuery(pictures, src), pictureUnread);

  return (
    <CheckSquare name={name} src={state.kind === PICTURE_STATE.READY ? state.url : undefined} />
  );
}

function CheckAvatar({
  pictures,
  name,
  src,
}: {
  pictures: GitHubPictureScope;
  name: string;
  src: string;
}): React.JSX.Element {
  const hosted = githubAvatarUrl(src);

  if (hosted === undefined) return <ProxiedCheckAvatar pictures={pictures} name={name} src={src} />;

  return <CheckSquare name={name} src={githubAvatarAt(hosted, PERSON_PICTURE_PIXELS)} />;
}

export function CheckLead({
  tone,
  pictures,
  name,
  avatarUrl,
}: {
  tone: CheckState;
  pictures: GitHubPictureScope;
  name: string;
  avatarUrl: string | undefined;
}): React.JSX.Element {
  return (
    <span className="inline-flex items-center gap-control-gap">
      <CheckGlyph state={tone} />
      {avatarUrl === undefined ? null : (
        <CheckAvatar pictures={pictures} name={name} src={avatarUrl} />
      )}
    </span>
  );
}

export function CheckRow({
  pictures,
  check,
  live,
  says,
}: {
  pictures: GitHubPictureScope;
  check: PullRequestCheck;
  live: boolean;
  says?: string | undefined;
}): React.JSX.Element {
  const openLink = useOpenLink();
  const duration = durationOf(check);
  const { url, avatarUrl, startedAt } = check;
  const running = check.state === CHECK_STATE.PENDING && startedAt !== null;

  return (
    <ListRow
      leading={
        <CheckLead
          tone={check.state}
          pictures={pictures}
          name={check.app ?? check.name}
          avatarUrl={avatarUrl}
        />
      }
      title={
        <>
          <ReplayPrivate>{check.name}</ReplayPrivate>
          <VisuallyHidden>, {CHECK_WORDS[check.state]}</VisuallyHidden>
        </>
      }
      description={says ?? check.app ?? undefined}
      descriptionReplayMasked
      meta={running ? live ? <Time at={startedAt} look={TIME_LOOK.DURATION} /> : null : duration}
      onPress={url === null ? undefined : () => openLink(url)}
      linkHref={url ?? undefined}
    />
  );
}

export function CheckList({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <List label="Check list" variant={LIST_VARIANT.CARD} density={LIST_DENSITY.DENSE}>
      {children}
    </List>
  );
}
