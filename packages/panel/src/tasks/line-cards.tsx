import { CHECK_STATE, type CheckState, PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { threadLineTitle } from "@repo/features/inbox-wire";
import { commentPlace, LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import { SUGGESTION_LEAD } from "@repo/features/reply-button-wire";
import {
  COMMENT_LINE_LEAD,
  COMMENT_LINE_REPLY_LEAD,
  CONCLUSION_WORDS,
  commentedMediaName,
  commentLineSubject,
  GITHUB_LINE_MARK,
  type GitHubLineFold,
  type GitHubLineMark as GitHubLineMarkRead,
  githubCheckState,
  githubLineFold,
  type LineLead,
  type MediaCommentReplyLine,
  SLACK_LINE_LEAD,
  SLACK_LINE_SUBJECT,
  THREAD_LINE_DID,
} from "@repo/features/transcript-lines";
import { heldValue } from "@repo/host/held-read";
import {
  AttachmentThumb,
  DISCLOSURE_FILL,
  type EventNote,
  EventNotes,
  OneLine,
  SUBJECT_FIT,
  type SubjectFit,
  SubjectLine,
} from "@repo/ui";
import { CircleCheckIcon, CircleSlashIcon, GLYPH } from "@repo/ui/icons";
import { PICTURE_STATE, usePicture } from "@repo/ui/picture-read";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import type {
  CommentLineMetadata,
  GitHubLineMetadata,
  SlackLineMetadata,
  SuggestedBy,
  ThreadLineMetadata,
} from "@repo/wire";
import { type ReactNode, useContext, useMemo } from "react";
import { PLAN_BODY_LAYOUT, Plan, PlanContent, PlanHeader, PlanIcon } from "../ai-elements/plan.js";
import { PULL_REQUEST_GLYPH } from "../entities/pull-request-glyph.js";
import { pictureUnread } from "../failure-report.js";
import { descriptionCommentsQuery, useLiveRead } from "../live-reads.js";
import { isAudioDataUrl, isVideoDataUrl } from "../media-data-url.js";
import { pictureQuery } from "../picture-query.js";
import { useAgentPictureDoor } from "./agent-pictures.js";
import { FileTypeIcon } from "./file-type-icon.js";
import { ChipOrLink, glyphLinkChip, linkChip, type MentionDoors } from "./mention-chip.js";
import { CheckList, CheckRow } from "./pull-request-check-rows.js";
import { ReviewBadge } from "./pull-request-people.js";
import { EntryPictures, usePictureDrawer } from "./pull-request-pictures.js";
import { useMentionDoors } from "./task-mentions.js";
import { TranscriptAgent } from "./transcript-agent.js";
import { type GitHubPictureDrawer, GitHubWords } from "./transcript-blocks.js";

function leadOf(lead: LineLead, received: boolean): string {
  return received ? lead.AFTER_NAME : lead.OWN;
}

function threadLink(
  agentId: string | undefined,
  itemId: string,
  doors: MentionDoors,
): string | undefined {
  if (agentId === undefined || doors.place.workspace === "") return undefined;

  return linkOf({ kind: LINK_DESTINATION.INBOX_ITEM, agentId, itemId }, doors.place.workspace);
}

export function ThreadLineHead({
  line,
  words,
  received,
  fit,
}: {
  line: ThreadLineMetadata;
  words: string;
  received: boolean;
  fit?: SubjectFit | undefined;
}): React.JSX.Element {
  const doors = useMentionDoors();
  const href = threadLink(useContext(TranscriptAgent), line.item_id, doors);

  const chip =
    href === undefined
      ? undefined
      : linkChip(href, threadLineTitle(words, line.event) ?? href, doors);

  return (
    <SubjectLine lead={leadOf(THREAD_LINE_DID[line.event], received)} fit={fit} data-thread-line="">
      {chip}
    </SubjectLine>
  );
}

export function SuggestionLineHead({
  suggestedBy,
  fit,
  then,
}: {
  suggestedBy: SuggestedBy;
  fit?: SubjectFit | undefined;
  then?: string | undefined;
}): React.JSX.Element {
  const doors = useMentionDoors();

  const href =
    doors.place.workspace === ""
      ? undefined
      : linkOf(
          { kind: LINK_DESTINATION.AGENT, agentId: suggestedBy.agent_id },
          doors.place.workspace,
        );

  return (
    <SubjectLine lead={SUGGESTION_LEAD} fit={fit} data-suggestion-line="">
      <span className="inline-flex min-w-0 items-center">
        {href === undefined ? (
          <ReplayPrivate>{suggestedBy.name}</ReplayPrivate>
        ) : (
          linkChip(href, suggestedBy.name, doors)
        )}
        {then}
      </span>
    </SubjectLine>
  );
}

function commentLink(
  line: CommentLineMetadata,
  agentId: string | undefined,
  doors: MentionDoors,
): string | undefined {
  if (doors.place.workspace === "") return undefined;

  const holder =
    line.task_id !== undefined
      ? { taskId: line.task_id }
      : line.agent_id !== undefined
        ? { agentId: line.agent_id }
        : agentId !== undefined
          ? { agentId }
          : undefined;

  if (holder === undefined) return undefined;

  if (line.media_id !== undefined) {
    const place = commentPlace(holder, line.thread_id, {
      mediaId: line.media_id,
    });

    return place === undefined ? undefined : linkOf(place, doors.place.workspace);
  }

  if (line.page_id !== undefined) {
    const place = commentPlace(holder, line.thread_id, { pageId: line.page_id });

    if (place !== undefined) return linkOf(place, doors.place.workspace);

    return linkOf(
      { kind: LINK_DESTINATION.PAGE, ...holder, pageId: line.page_id },
      doors.place.workspace,
    );
  }

  return "taskId" in holder
    ? linkOf({ kind: LINK_DESTINATION.TASK, taskId: holder.taskId }, doors.place.workspace)
    : undefined;
}

function CommentChip({
  line,
  agentId,
  subject = commentLineSubject(line),
  glyph,
}: {
  line: CommentLineMetadata;
  agentId?: string | undefined;
  subject?: string | undefined;
  glyph?: ReactNode;
}): React.JSX.Element {
  const doors = useMentionDoors();
  const href = commentLink(line, agentId, doors);
  const chip = href === undefined ? undefined : glyphLinkChip(href, subject, glyph, doors);

  return chip ?? <ReplayPrivate>{subject}</ReplayPrivate>;
}

export function CommentLineHead({
  line,
  received,
  fit,
  lead = COMMENT_LINE_LEAD,
  agentId,
  subject,
  glyph,
}: {
  line: CommentLineMetadata;
  received: boolean;
  fit?: SubjectFit | undefined;
  lead?: LineLead | undefined;
  agentId?: string | undefined;
  subject?: string | undefined;
  glyph?: ReactNode;
}): React.JSX.Element {
  return (
    <SubjectLine lead={leadOf(lead, received)} fit={fit} data-comment-line="">
      <CommentChip line={line} agentId={agentId} subject={subject} glyph={glyph} />
    </SubjectLine>
  );
}

function useCommentedMedia({ line, name }: MediaCommentReplyLine, agentId: string, near: boolean) {
  const mediaId = line.media_id;
  const { held } = useLiveRead(descriptionCommentsQuery(near ? { mediaId } : undefined));
  const thread = heldValue(held)?.find((each) => each.id === line.thread_id);
  const pictured = thread !== undefined && thread.media?.timestampMs === undefined;
  const door = useAgentPictureDoor(line.agent_id ?? agentId);

  const picture = usePicture(
    pictureQuery(door.owner, mediaId, pictured ? door.read : undefined),
    pictureUnread,
  );

  const drawn =
    pictured &&
    picture.kind === PICTURE_STATE.READY &&
    !isVideoDataUrl(picture.url) &&
    !isAudioDataUrl(picture.url);

  return {
    subject: (thread === undefined ? undefined : commentedMediaName(thread)) ?? name,
    glyph: drawn ? (
      <AttachmentThumb image={picture.url} region={thread.media?.region} />
    ) : undefined,
  };
}

export function MediaCommentReplyHead({
  reply,
  agentId,
}: {
  reply: MediaCommentReplyLine;
  agentId: string;
}): React.JSX.Element {
  const { subject, glyph } = useCommentedMedia(reply, agentId, true);

  return (
    <CommentLineHead
      line={reply.line}
      received={false}
      fit={SUBJECT_FIT.OWN}
      lead={COMMENT_LINE_REPLY_LEAD}
      agentId={agentId}
      subject={subject}
      glyph={glyph}
    />
  );
}

export function MediaCommentChip({
  reply,
  agentId,
  near,
}: {
  reply: MediaCommentReplyLine;
  agentId: string;
  near: boolean;
}): React.JSX.Element {
  const { subject, glyph } = useCommentedMedia(reply, agentId, near);

  return <CommentChip line={reply.line} agentId={agentId} subject={subject} glyph={glyph} />;
}

export function SlackLineHead({
  line,
  received,
}: {
  line: SlackLineMetadata;
  received: boolean;
}): React.JSX.Element {
  const doors = useMentionDoors();
  const chip = line.url === undefined ? undefined : linkChip(line.url, SLACK_LINE_SUBJECT, doors);

  return (
    <SubjectLine lead={leadOf(SLACK_LINE_LEAD, received)} fit={SUBJECT_FIT.OWN} data-slack-line="">
      {chip ?? SLACK_LINE_SUBJECT}
    </SubjectLine>
  );
}

const MARK_INK = {
  FAILED: "text-destructive",
  PASSED: "text-complete",
  QUIET: "text-muted-foreground",
  MERGED: "text-merged",
} as const;

type MarkInk = (typeof MARK_INK)[keyof typeof MARK_INK];

const MergedGlyph = PULL_REQUEST_GLYPH[PULL_REQUEST_STATE.MERGED];
const ClosedGlyph = PULL_REQUEST_GLYPH[PULL_REQUEST_STATE.CLOSED];

function CardMark({ ink, children }: { ink: MarkInk; children: ReactNode }): React.JSX.Element {
  return (
    <span className={`github-line-mark inline-grid place-items-center [&>svg]:size-ui-12 ${ink}`}>
      {children}
    </span>
  );
}

function GitHubLineMark({ mark }: { mark: GitHubLineMarkRead }): React.JSX.Element {
  switch (mark.kind) {
    case GITHUB_LINE_MARK.REVIEW:
      return <ReviewBadge state={mark.review} />;
    case GITHUB_LINE_MARK.COMMENT:
      return (
        <CardMark ink={MARK_INK.QUIET}>
          <GLYPH.COMMENT />
        </CardMark>
      );
    case GITHUB_LINE_MARK.CHECKS:
      return <ChecksMark standing={mark.checks} />;
    case GITHUB_LINE_MARK.MERGED:
      return (
        <CardMark ink={MARK_INK.MERGED}>
          <MergedGlyph />
        </CardMark>
      );
    case GITHUB_LINE_MARK.CLOSED:
      return (
        <CardMark ink={MARK_INK.FAILED}>
          <ClosedGlyph />
        </CardMark>
      );
  }
}

function ChecksMark({ standing }: { standing: CheckState }): React.JSX.Element {
  if (standing === CHECK_STATE.FAILED) {
    return (
      <CardMark ink={MARK_INK.FAILED}>
        <GLYPH.FAILED />
      </CardMark>
    );
  }

  return standing === CHECK_STATE.SKIPPED ? (
    <CardMark ink={MARK_INK.QUIET}>
      <CircleSlashIcon />
    </CardMark>
  ) : (
    <CardMark ink={MARK_INK.PASSED}>
      <CircleCheckIcon />
    </CardMark>
  );
}

const NO_PICTURE: GitHubPictureDrawer = () => undefined;

function GitHubLineWords({
  words,
  html,
}: {
  words: string;
  html: string | undefined;
}): React.JSX.Element {
  const agentId = useContext(TranscriptAgent);
  const scope = useMemo(() => ({ agentId: agentId ?? "" }), [agentId]);
  const drawn = usePictureDrawer(scope);

  const picture = agentId === undefined ? NO_PICTURE : drawn;

  if (html === undefined) return <GitHubWords source={{ markdown: words }} picture={picture} />;

  return (
    <EntryPictures html={html}>
      <GitHubWords source={{ html }} picture={picture} />
    </EntryPictures>
  );
}

function commentNote(
  comment: NonNullable<GitHubLineMetadata["comments"]>[number],
  at: number,
): EventNote {
  const name = comment.path.split("/").at(-1) ?? comment.path;

  return {
    key: String(at),
    glyph: <FileTypeIcon name={name} />,
    where: (
      <>
        <ChipOrLink href={comment.url} words={comment.path} />
        {comment.line === undefined ? null : (
          <span className="text-muted-foreground"> L{comment.line}</span>
        )}
      </>
    ),
    body:
      comment.body === "" ? null : (
        <GitHubLineWords words={comment.body} html={comment.body_html} />
      ),
  };
}

function GitHubCheckRows({ checks }: { checks: GitHubLineFold["checks"] }): React.JSX.Element {
  const agentId = useContext(TranscriptAgent) ?? "";
  const scope = useMemo(() => ({ agentId }), [agentId]);

  return (
    <CheckList>
      {checks.map((check, at) => (
        <CheckRow
          key={`${at}`}
          pictures={scope}
          live={false}
          says={CONCLUSION_WORDS[check.conclusion]}
          check={{
            name: check.name,
            app: null,
            state: githubCheckState(check.conclusion),
            url: check.url ?? null,
            startedAt: null,
            completedAt: null,
          }}
        />
      ))}
    </CheckList>
  );
}

export function GitHubLineCard({
  line,
  words,
  sender,
}: {
  line: GitHubLineMetadata;
  words: string;
  sender: ReactNode;
}): React.JSX.Element {
  const doors = useMentionDoors();
  const fold = githubLineFold(line, words);
  const by = fold.by === undefined ? null : sender;

  return (
    <Plan
      data-github-line={line.event}
      open={fold.folds ? undefined : false}
      fill={DISCLOSURE_FILL.ACTIONS}
      actions={
        <span className="github-line-head flex min-w-0 flex-1 flex-wrap items-baseline gap-x-tight-gap gap-y-tight-gap overflow-clip [overflow-clip-margin:var(--ui-inline-ref-bleed)] py-row-inset">
          {by == null ? null : (
            <span className="inline-flex min-w-0 max-w-full overflow-clip [overflow-clip-margin:var(--ui-inline-ref-bleed)]">
              {by}
            </span>
          )}
          <span className="flex min-w-0 max-w-full flex-1 basis-auto items-baseline gap-tight-gap whitespace-nowrap">
            <OneLine className="min-w-0 text-muted-foreground">{fold.does}</OneLine>
            <span className="inline-flex flex-none">
              <ChipOrLink href={fold.page} words={fold.target} doors={doors} />
            </span>
            {fold.count === undefined ? null : (
              <OneLine className="ms-auto min-w-0 shrink-[1000] grow-0 basis-auto ps-tight-gap text-muted-foreground">
                {fold.count}
              </OneLine>
            )}
          </span>
        </span>
      }
    >
      <PlanHeader folds={fold.folds} aria-label={fold.heard}>
        <PlanIcon>
          <GitHubLineMark mark={fold.mark} />
        </PlanIcon>
      </PlanHeader>
      {fold.folds ? (
        <PlanContent layout={PLAN_BODY_LAYOUT.STACK}>
          {fold.said === "" ? null : <GitHubLineWords words={fold.said} html={line.words_html} />}
          <EventNotes notes={fold.comments.map(commentNote)} />
          {fold.checks.length > 0 ? <GitHubCheckRows checks={fold.checks} /> : null}
        </PlanContent>
      ) : null}
    </Plan>
  );
}
