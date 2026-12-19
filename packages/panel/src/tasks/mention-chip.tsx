import { checkoutRelativePath } from "@repo/features/checkout-path";
import { CHIP_REACH, type ChipReach, reachedChipName } from "@repo/features/chip-reach";
import {
  type DateSpan,
  dateChipText,
  dateDistance,
  dateWhole,
  readerZone,
} from "@repo/features/date-mention";
import { descriptionSections } from "@repo/features/description-sections";
import {
  ENTITY_KIND,
  ENTITY_WORD,
  entityName,
  entityOfDestination,
  entityOfMention,
  entityWordHeard,
  type KnownNames,
} from "@repo/features/entity-kind";
import type { InboxItemPlace } from "@repo/features/inbox-attachment-link";
import {
  githubCommentOf,
  issueAddressOf,
  LINK_DESTINATION,
  type LinkDestination,
  linkOf,
  MENTION_SIGIL,
  pullRequestAddressOf,
  type ReadLink,
  readGitHubPage,
  readLink,
  taskNumberOf,
  withTaskId,
} from "@repo/features/link-grammar";
import type { LinkStanding } from "@repo/features/link-standing-model";
import type { MentionHolder } from "@repo/features/mention-holder";
import {
  type DescriptionMention,
  decodeMention,
  encodeMention,
  githubCommentLabel,
  isBareLink,
  LINK_CHIP,
  linkChipOf,
  MENTION_KIND,
  type Mention,
  type MentionLines,
  type MentionPlace,
  mentionChipLabel,
  mentionName,
  type NumberedTaskIdOf,
  pageRepositoryOf,
  pastedLinkChip,
} from "@repo/features/mention-link";
import type { MessagePreview } from "@repo/features/message-preview-wire";
import {
  PLACE_WITHIN,
  PLACE_WITHIN_WORDS,
  type PlaceWithin,
  type PlaceWithinAt,
  placeChipLook,
} from "@repo/features/place-chip-model";
import { sectionAnchors } from "@repo/features/section-anchor";
import { isWebAddress } from "@repo/host/acts";
import {
  HOVER_CARD_ROW_LOOK,
  HoverCard,
  HoverCardHead,
  HoverCardNote,
  HoverCardRow,
  HoverCardRule,
  INLINE_REF_FIT,
  INLINE_REF_LOOK,
  INLINE_REF_NAME,
  InlineRef,
  InlineRefFitScope,
  OneLine,
  TEXT_LINK_LOOK,
  TextLink,
  useCardChoice,
  useMinute,
} from "@repo/ui";
import type { Actor } from "@repo/ui/actor-model";
import { pullRequestLabelOf } from "@repo/ui/tab-strip-model";
import type { ReactNode } from "react";
import type {
  HeadingsChange,
  MentionNode,
  MentionNodeDoors,
} from "../description-editor/contract.js";
import { usePullRequestTabAsked } from "../desktop/pages-on-demand.js";
import { branchNote, entityCard, entityHasCard } from "../entities/entity-card.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { type AgentTiles, entityMark } from "../entities/entity-mark.js";
import type { LinkDrawer, MarkdownSpan } from "../markdown-message.js";
import { LinkAutomations, useSectionHeading } from "./chip-cards.js";
import { ClosedChip, useChipReach } from "./chip-reach.js";
import {
  DATE_PICKER_CLOSE,
  type DatePicked,
  type DatePickerOpening,
  dateMentionNode,
} from "./date-picker.js";
import { useInboxItemTitle } from "./inbox-item-chip.js";
import { LINKED_PREVIEW, useChipPreview } from "./message-preview-read.js";
import { OpenedByRow, PullRequestCard } from "./pull-request-card.js";
import { usePullRequestsOnGitHub } from "./pull-request-opens.js";
import { WrittenAs } from "./selection-markdown.js";
import { useNamesOf, useWordTargets } from "./use-known-names.js";
import { useLinkStanding, useNumberedTaskId, useWordsWorkspaceId } from "./use-link-standing.js";
import { useOpenLink } from "./use-open-link.js";
import { useWordsDates } from "./words-dates.js";
import {
  MachineChipOwner,
  useMachineNameMark,
  useMachineOwnerHeard,
  useMachinePress,
} from "./workspace-machines.js";

const MENTION_STATE = {
  FOUND: "found",
  GONE: "gone",
} as const;

type MentionState = (typeof MENTION_STATE)[keyof typeof MENTION_STATE];

export type OpenFileLines = Omit<MentionLines, "commit"> & { readonly commit?: string | undefined };

export interface MentionDoors {
  readonly holder: MentionHolder | undefined;
  readonly place: MentionPlace;
  readonly anchors: ReadonlySet<string>;
  readonly onOpenTask: (mention: DescriptionMention) => void;
  readonly onOpenFile: ((path: string, lines: OpenFileLines | undefined) => void) | undefined;
  readonly onOpenTurnChanges?: ((agentId: string, messageId: string) => void) | undefined;
  readonly onOpenAgent?: ((agentId: string) => void) | undefined;
  readonly agentOf?: ((agentId: string) => MentionedAgentLook | undefined) | undefined;
  readonly pullRequestOf?: ((url: string) => ReactNode | undefined) | undefined;
}

interface MentionedAgentLook {
  readonly actor: Actor;
  readonly card: ReactNode;
}

export function retargetedMention(
  taskId: string,
  place: MentionPlace,
  target: string,
  change: HeadingsChange,
): MentionNode | undefined {
  const mention = decodeMention(target, place.repository);

  if (mention?.kind !== MENTION_KIND.SECTION || mention.taskId !== taskId) return undefined;
  const was = sectionAnchors(change.before);
  const is = sectionAnchors(change.after);
  const at = was.indexOf(mention.anchor);
  const kept = change.kept.get(at) ?? -1;
  const now = is[kept];
  const heading = change.after[kept];

  if (now === undefined || now === "" || heading === undefined) return undefined;

  if (now === mention.anchor && heading === change.before[at]) return undefined;

  return { name: heading, target: encodeMention({ ...mention, anchor: now }, place) };
}

const WHOLE_KINDS: ReadonlySet<Mention["kind"]> = new Set([
  MENTION_KIND.PERSON,
  MENTION_KIND.SERVER,
  MENTION_KIND.TOOL,
  MENTION_KIND.MAC_APP,
  MENTION_KIND.COMPUTER,
  MENTION_KIND.MACHINE,
  MENTION_KIND.SLACK_USER,
  MENTION_KIND.SLACK_USERGROUP,
]);

const GONE_WORDS = "No longer in the description";

function mentionState(mention: Mention, doors: MentionDoors): MentionState {
  if (mention.kind !== MENTION_KIND.SECTION || mention.taskId !== doors.holder?.taskId) {
    return MENTION_STATE.FOUND;
  }

  return doors.anchors.has(mention.anchor) ? MENTION_STATE.FOUND : MENTION_STATE.GONE;
}

function pressOf(
  mention: Mention,
  target: string,
  state: MentionState,
  doors: MentionDoors,
  openLink: (href: string) => void,
): (() => void) | undefined {
  switch (mention.kind) {
    case MENTION_KIND.LINK:
      return () => openLink(mention.url);
    case MENTION_KIND.FILE:
    case MENTION_KIND.FOLDER: {
      const { onOpenFile } = doors;

      if (onOpenFile !== undefined) {
        return mention.kind === MENTION_KIND.FILE
          ? () => onOpenFile(mention.path, mention.lines)
          : undefined;
      }

      return readGitHubPage(target) === undefined ? undefined : () => openLink(target);
    }

    case MENTION_KIND.SERVER:
    case MENTION_KIND.TOOL:
    case MENTION_KIND.DATE:
    case MENTION_KIND.MAC_APP:
    case MENTION_KIND.COMPUTER:
    case MENTION_KIND.MACHINE:
    case MENTION_KIND.SLACK_USER:
    case MENTION_KIND.SLACK_USERGROUP:
      return undefined;
    case MENTION_KIND.TASK:
      return () => doors.onOpenTask(mention);
    case MENTION_KIND.SECTION:
      return () =>
        doors.onOpenTask(
          state === MENTION_STATE.FOUND
            ? mention
            : { kind: MENTION_KIND.TASK, taskId: mention.taskId },
        );
    case MENTION_KIND.AGENT: {
      const { onOpenAgent } = doors;

      return onOpenAgent === undefined
        ? () => openLink(target)
        : () => onOpenAgent(mention.agentId);
    }

    case MENTION_KIND.PAGE:
    case MENTION_KIND.PERSON:
      return () => openLink(target);
    case MENTION_KIND.APP:
      return () => doors.onOpenTask({ kind: MENTION_KIND.TASK, taskId: mention.taskId });
  }
}

function leavesFor(mention: Mention, target: string, doors: MentionDoors): boolean {
  if (!isWebAddress(target) || readLink(target) !== undefined) return false;

  if (mention.kind === MENTION_KIND.LINK) return true;
  const paged = mention.kind === MENTION_KIND.FILE || mention.kind === MENTION_KIND.FOLDER;

  return paged && doors.onOpenFile === undefined;
}

function agentTiles(doors: MentionDoors): AgentTiles | undefined {
  const { agentOf } = doors;

  if (agentOf === undefined) return undefined;

  return { tileOf: (agentId) => agentOf(agentId)?.actor };
}

function MentionGlyph({
  mention,
  target,
  name,
  doors,
  known,
  standing,
}: {
  mention: Mention;
  target: string;
  name: string;
  doors: MentionDoors;
  known: KnownNames;
  standing?: LinkStanding | undefined;
}): ReactNode {
  return entityMark(entityOfMention(mention), {
    name,
    known,
    workspace: readLink(target)?.workspace ?? doors.place.workspace,
    tiles: agentTiles(doors),
    standing,
  });
}

function noteOf(
  mention: Mention,
  state: MentionState,
  standing: LinkStanding | undefined,
): string | undefined {
  if (state === MENTION_STATE.GONE) return GONE_WORDS;

  if (mention.kind === MENTION_KIND.LINK) return standing === undefined ? mention.url : undefined;

  return undefined;
}

function MentionCard({
  mention,
  target,
  name,
  state,
  doors,
  known,
  standing,
}: {
  mention: Mention;
  target: string;
  name: string;
  state: MentionState;
  doors: MentionDoors;
  known: KnownNames;
  standing: LinkStanding | undefined;
}): ReactNode {
  const workspaceId = useWordsWorkspaceId({
    taskId: doors.holder?.taskId,
    workspace: doors.place.workspace,
  });

  const repository = doors.place.repository ?? undefined;
  const comment = mention.kind === MENTION_KIND.LINK ? githubCommentOf(mention.url) : undefined;

  if (mention.kind === MENTION_KIND.LINK && comment !== undefined) {
    return (
      <WithinCard
        glyph={
          <MentionGlyph
            mention={mention}
            target={target}
            name={name}
            doors={doors}
            known={known}
            standing={standing}
          />
        }
        name={name}
      >
        <WithinRow
          at={PLACE_WITHIN.ON}
          chip={
            <MentionChip
              mention={{ ...mention, url: comment.page }}
              target={comment.page}
              name={name}
              doors={doors}
              bare
              carded={false}
            />
          }
        />
      </WithinCard>
    );
  }

  const tabCard =
    mention.kind === MENTION_KIND.AGENT ? doors.agentOf?.(mention.agentId)?.card : undefined;

  if (tabCard !== undefined) return tabCard;

  const changesCard =
    mention.kind === MENTION_KIND.LINK ? doors.pullRequestOf?.(mention.url) : undefined;

  if (changesCard !== undefined) return changesCard;
  const whole = mention.kind === MENTION_KIND.FOLDER ? `${mention.path}/` : name;
  const note = noteOf(mention, state, standing);

  const hasOwn =
    mention.kind === MENTION_KIND.FOLDER || standing !== undefined || note !== undefined;

  const glyph = (
    <MentionGlyph
      mention={mention}
      target={target}
      name={name}
      doors={doors}
      known={known}
      standing={standing}
    />
  );

  const card = !hasOwn ? undefined : mention.kind === MENTION_KIND.LINK &&
    standing?.pullRequest !== undefined ? (
    <PullRequestCard
      pullRequest={{ ...standing.pullRequest, title: standing.title, url: mention.url }}
      place={{ taskId: null, workspaceId }}
    />
  ) : (
    <HoverCard data-mention-card="">
      <HoverCardHead
        glyph={glyph}
        name={standing?.title ?? whole}
        sub={mention.kind === MENTION_KIND.FOLDER ? repository : undefined}
      />
      {mention.kind === MENTION_KIND.FOLDER ? (
        <OptionalNote words={branchNote(repository)} />
      ) : null}
      {standing === undefined ? null : (
        <HoverCardNote>
          {standing.state === undefined ? standing.key : `${standing.key} · ${standing.state}`}
        </HoverCardNote>
      )}
      {note === undefined ? null : <HoverCardNote>{note}</HoverCardNote>}
      {standing?.opener === undefined ? null : <OpenedByRow opener={standing.opener} />}
    </HoverCard>
  );

  return entityCard(entityOfMention(mention), {
    own: card,
    glyph,
    name,
    workspace: readLink(target)?.workspace ?? doors.place.workspace,
    wordsWorkspaceId: workspaceId,
    repository,
    gone: state === MENTION_STATE.GONE ? GONE_WORDS : undefined,
  });
}

function OptionalNote({ words }: { words: string | undefined }): ReactNode {
  return words === undefined ? null : <HoverCardNote>{words}</HoverCardNote>;
}

export function MentionChipCard({
  mention,
  target,
  name,
  doors,
  standing,
}: {
  mention: Mention;
  target: string;
  name: string;
  doors: MentionDoors;
  standing: LinkStanding | undefined;
}): ReactNode {
  const known = useNamesOf(mention);

  return (
    <MentionCard
      mention={mention}
      target={target}
      name={name}
      state={mentionState(mention, doors)}
      doors={doors}
      known={known}
      standing={standing}
    />
  );
}

function chipName(
  mention: Mention,
  written: string,
  bare: boolean,
  known: KnownNames,
  standing: LinkStanding | undefined,
  heading: string | undefined,
  repository: string | null,
): string {
  const entity = entityOfMention(mention);
  const { live, held } = entityName(entity, known, { heading, answered: standing, repository });

  return (live || bare ? held : undefined) ?? written;
}

export function githubName(
  mention: Mention,
  standing: LinkStanding | undefined,
): string | undefined {
  if (mention.kind !== MENTION_KIND.LINK || standing === undefined) return undefined;

  if (standing.pullRequest === undefined && standing.issue === undefined) return undefined;
  const address = pullRequestAddressOf(mention.url) ?? issueAddressOf(mention.url);

  if (address === undefined) return undefined;

  return githubCommentLabel(
    mention.url,
    pullRequestLabelOf({ number: address.number, title: standing.title }),
  );
}

interface MentionChipProps {
  mention: Mention;
  target: string;
  name: string;
  doors: MentionDoors;
  bare?: boolean;
  state?: ReactNode;
  carded?: boolean;
}

function MentionChip(props: MentionChipProps): React.JSX.Element {
  const { mention, target, doors, state } = props;
  const entity = entityOfMention(mention);
  const reach = useChipReach(entity, readLink(target)?.workspace ?? doors.place.workspace);

  if (reach === CHIP_REACH.CLOSED) {
    return <ClosedChip entity={entity} state={state} kind={mention.kind} />;
  }

  return <OpenMentionChip {...props} reach={reach} />;
}

function OpenMentionChip({
  mention,
  target,
  name: written,
  doors,
  bare = false,
  state: told,
  carded = true,
  reach,
}: MentionChipProps & { reach: ChipReach }): React.JSX.Element {
  const openLink = useOpenLink();
  const known = useNamesOf(mention);

  const standing = useLinkStanding(mention, {
    taskId: doors.holder?.taskId,
    workspace: doors.place.workspace,
  });

  const section = mention.kind === MENTION_KIND.SECTION ? mention : undefined;
  const heading = useSectionHeading(section?.taskId, section?.anchor ?? "");
  const keys = useWordTargets();
  const keyTarget = keys.get(written);

  const keyNames =
    keyTarget === undefined ? undefined : decodeMention(keyTarget, doors.place.repository);

  const keyed =
    mention.kind === MENTION_KIND.TASK &&
    keyNames?.kind === MENTION_KIND.TASK &&
    keyNames.taskId === mention.taskId;

  const github = githubName(mention, standing);

  const held = keyed
    ? written
    : chipName(mention, written, bare, known, standing, heading, doors.place.repository);

  const name = reachedChipName(
    reach,
    github ??
      (mention.kind === MENTION_KIND.LINK && bare ? githubCommentLabel(mention.url, held) : held),
    written,
    entityOfMention(mention).kind,
  );

  const pull = mention.kind === MENTION_KIND.LINK ? pullRequestAddressOf(mention.url) : undefined;
  const onGitHub = usePullRequestsOnGitHub();
  usePullRequestTabAsked(pull !== undefined && !onGitHub);
  const comment = mention.kind === MENTION_KIND.LINK ? githubCommentOf(mention.url) : undefined;
  const label = mentionChipLabel(mention, name);

  const whole =
    (github !== undefined && pull !== undefined) || keyed || WHOLE_KINDS.has(mention.kind);

  const state = mentionState(mention, doors);
  const chooseCard = useCardChoice();
  const machineId = mention.kind === MENTION_KIND.MACHINE ? mention.machineId : undefined;
  const machineWorkspace = readLink(target)?.workspace ?? doors.place.workspace;
  const machinePress = useMachinePress(machineId, machineWorkspace);

  const press =
    machineId === undefined ? pressOf(mention, target, state, doors, openLink) : machinePress;

  const ownerHeard = useMachineOwnerHeard(ownedMachineOf(mention), machineWorkspace);

  const appMachine = mention.kind === MENTION_KIND.MAC_APP ? mention.machine : undefined;
  const machineMark = useMachineNameMark(appMachine, machineWorkspace, label);

  const hasOwn =
    mention.kind === MENTION_KIND.FOLDER ||
    standing !== undefined ||
    noteOf(mention, state, standing) !== undefined;

  const hasCard =
    carded &&
    (comment !== undefined ||
      (mention.kind === MENTION_KIND.AGENT &&
        doors.agentOf?.(mention.agentId)?.card !== undefined) ||
      (mention.kind === MENTION_KIND.LINK && doors.pullRequestOf?.(mention.url) !== undefined) ||
      entityHasCard(entityOfMention(mention), hasOwn));

  const card = hasCard ? (
    <MentionCard
      mention={mention}
      target={target}
      name={name}
      state={state}
      doors={doors}
      known={known}
      standing={standing}
    />
  ) : undefined;

  return (
    <InlineRef
      look={INLINE_REF_LOOK.PILL}
      glyph={
        <MentionGlyph
          mention={mention}
          target={target}
          name={name}
          doors={doors}
          known={known}
          standing={standing}
        />
      }
      kind={entityWordHeard(entityOfMention(mention).kind, label)}
      label={label}
      name={whole ? INLINE_REF_NAME.WHOLE : INLINE_REF_NAME.NAME}
      before={ownerOf(mention, target, doors)}
      mark={machineMark}
      heard={ownerHeard ?? standing?.state}
      state={told}
      gone={state === MENTION_STATE.GONE}
      onPress={
        press === undefined
          ? undefined
          : (event) => {
              event.stopPropagation();
              press();
              chooseCard?.();
            }
      }
      hint={hasCard ? undefined : false}
      card={card}
      linkHref={press === undefined ? undefined : target}
      leaves={leavesFor(mention, target, doors)}
      data-mention-ref=""
      data-kind={mention.kind}
      data-state={state}
    />
  );
}

function ownedMachineOf(mention: Mention): string | undefined {
  if (mention.kind === MENTION_KIND.MACHINE) return mention.machineId;

  return mention.kind === MENTION_KIND.MAC_APP ? mention.machine : undefined;
}

function ownerOf(mention: Mention, target: string, doors: MentionDoors): ReactNode {
  if (mention.kind !== MENTION_KIND.MACHINE) return undefined;

  return (
    <MachineChipOwner
      machineId={mention.machineId}
      workspace={readLink(target)?.workspace ?? doors.place.workspace}
    />
  );
}

type DateMention = Extract<Mention, { readonly kind: typeof MENTION_KIND.DATE }>;

function DateCard({ date }: { date: DateMention }): React.JSX.Element {
  const now = useMinute();
  const zone = readerZone();

  return (
    <HoverCard data-date-card="">
      <HoverCardHead glyph={<EntityGlyph kind={ENTITY_KIND.DATE} />} name={dateWhole(date, zone)} />
      <HoverCardNote>{dateDistance(date, now, zone)}</HoverCardNote>
    </HoverCard>
  );
}

function DateChip({
  date,
  onPick,
}: {
  date: DateMention;
  onPick?: ((chip: Element) => void) | undefined;
}): React.JSX.Element {
  const now = useMinute();

  return (
    <InlineRef
      look={INLINE_REF_LOOK.PILL}
      glyph={<EntityGlyph kind={ENTITY_KIND.DATE} />}
      kind={ENTITY_WORD[ENTITY_KIND.DATE]}
      label={dateChipText(date, now, readerZone())}
      name={INLINE_REF_NAME.WHOLE}
      card={<DateCard date={date} />}
      onPress={
        onPick === undefined
          ? undefined
          : (event) => {
              event.stopPropagation();
              onPick(event.currentTarget);
            }
      }
      data-mention-ref=""
      data-kind={date.kind}
      data-state={MENTION_STATE.FOUND}
    />
  );
}

function WrittenDateChip({
  date,
  at,
  place,
}: {
  date: DateMention;
  at: MarkdownSpan | undefined;
  place: MentionPlace;
}): React.JSX.Element {
  const dates = useWordsDates();

  return (
    <DateChip
      date={date}
      onPick={
        dates === undefined || at === undefined
          ? undefined
          : (chip) => dates.pick({ at, date, place }, chip)
      }
    />
  );
}

function placeTaskId(place: LinkDestination): string | undefined {
  return "taskId" in place ? place.taskId : undefined;
}

function PlaceGlyph({
  place,
  name,
  workspace,
  known,
  doors,
}: {
  place: LinkDestination;
  name: string;
  workspace: string;
  known: KnownNames;
  doors: MentionDoors;
}): ReactNode {
  return entityMark(entityOfDestination(place), {
    name,
    known,
    workspace,
    tiles: agentTiles(doors),
    standing: undefined,
  });
}

interface PlaceChipProps {
  href: string;
  place: LinkDestination;
  workspace: string;
  label: string | undefined;
  doors: MentionDoors;
  read?: ((known: KnownNames) => KnownNames) | undefined;
  drawnLabel?: ReactNode;
  threadRoot?: string | undefined;
  carded?: boolean;
}

function PlaceChip(props: PlaceChipProps): React.JSX.Element {
  const entity = entityOfDestination(props.place);
  const reach = useChipReach(entity, props.workspace);

  if (reach === CHIP_REACH.CLOSED) {
    return <ClosedChip entity={entity} kind={MENTION_KIND_PLACE} />;
  }

  return <OpenPlaceChip {...props} reach={reach} />;
}

function OpenPlaceChip({
  href,
  place,
  workspace,
  label,
  doors,
  read,
  drawnLabel: written,
  threadRoot,
  carded = true,
  reach,
}: PlaceChipProps & { reach: ChipReach }): React.JSX.Element {
  const openLink = useOpenLink();
  const held = useNamesOf(place);
  const known = read === undefined ? held : read(held);
  const look = placeChipLook(place, label, known);
  const name = reachedChipName(reach, look.name, label, entityOfDestination(place).kind);
  const { within } = look;
  const drawnLabel = reach === CHIP_REACH.OPEN ? written : undefined;

  const glyph = (
    <PlaceGlyph place={place} name={name} workspace={workspace} known={known} doors={doors} />
  );

  const own =
    within.length === 0 || !carded ? undefined : (
      <WithinCard glyph={glyph} name={name}>
        <PlaceWithinRows within={within} workspace={workspace} doors={doors} />
      </WithinCard>
    );

  const hasCard = carded && entityHasCard(entityOfDestination(place), own !== undefined);

  const card = hasCard ? (
    <PlaceCard
      place={place}
      workspace={workspace}
      name={name}
      glyph={glyph}
      fallback={own}
      threadRoot={threadRoot}
    />
  ) : undefined;

  return (
    <InlineRef
      look={INLINE_REF_LOOK.PILL}
      glyph={glyph}
      kind={entityWordHeard(entityOfDestination(place).kind, name)}
      label={name}
      drawnLabel={drawnLabel}
      onPress={(event) => {
        event.stopPropagation();
        openLink(href);
      }}
      hint={hasCard ? undefined : false}
      card={card}
      linkHref={href}
      data-mention-ref=""
      data-kind={MENTION_KIND_PLACE}
    />
  );
}

function WithinCard({
  glyph,
  name,
  children,
}: {
  glyph: ReactNode;
  name: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <HoverCard data-mention-card="">
      <HoverCardHead glyph={glyph} name={name} />
      <HoverCardRule />
      {children}
    </HoverCard>
  );
}

function WithinRow({ at, chip }: { at: PlaceWithinAt; chip: ReactNode }): React.JSX.Element {
  return (
    <HoverCardRow
      look={HOVER_CARD_ROW_LOOK.DETAIL}
      label={
        <>
          {PLACE_WITHIN_WORDS[at]} {chip}
        </>
      }
    />
  );
}

function PlaceWithinRows({
  within,
  workspace,
  doors,
}: {
  within: readonly PlaceWithin[];
  workspace: string;
  doors: MentionDoors;
}): ReactNode {
  return within.map(({ at, place, name }) => (
    <WithinRow
      key={at}
      at={at}
      chip={
        <PlaceChip
          href={linkOf(place, workspace)}
          place={place}
          workspace={workspace}
          label={name}
          doors={doors}
          carded={false}
        />
      }
    />
  ));
}

function PlaceCard({
  place,
  workspace,
  name,
  glyph,
  fallback,
  threadRoot,
}: {
  place: LinkDestination;
  workspace: string;
  name: string;
  glyph: ReactNode;
  fallback: ReactNode;
  threadRoot?: string | undefined;
}): ReactNode {
  const workspaceId = useWordsWorkspaceId({ taskId: placeTaskId(place), workspace });

  return entityCard(entityOfDestination(place), {
    own: fallback,
    glyph,
    name,
    workspace,
    wordsWorkspaceId: workspaceId,
    repository: undefined,
    gone: undefined,
    threadRoot,
  });
}

const GENERIC_MESSAGE_LABEL = /^Message(?:\s+from\s+.+)?$/i;

function isGenericMessageLabel(label: string | undefined, defaultLabel: string): boolean {
  if (label === undefined) return true;
  const trimmed = label.trim();

  return (
    trimmed === "" ||
    trimmed === defaultLabel ||
    GENERIC_MESSAGE_LABEL.test(trimmed) ||
    isWebAddress(trimmed)
  );
}

const MESSAGE_CHIP_WORDS = {
  FROM: (author: string) => `Message from ${author}`,
  UNREAD: "Message",
} as const;

function messagePreviewLabel(preview: MessagePreview): string | undefined {
  const author = preview.authorName.trim();

  return author === "" ? undefined : MESSAGE_CHIP_WORDS.FROM(author);
}

function MessageChip({
  place,
  label,
  drawnLabel,
  ...chip
}: {
  href: string;
  place: Extract<LinkDestination, { readonly kind: typeof LINK_DESTINATION.MESSAGE }>;
  workspace: string;
  label: string | undefined;
  doors: MentionDoors;
  drawnLabel?: ReactNode;
}): React.JSX.Element {
  const held = useNamesOf(place);
  const defaultLabel = placeChipLook(place, undefined, held).name;
  const generic = drawnLabel === undefined && isGenericMessageLabel(label, defaultLabel);
  const preview = useChipPreview({ agentId: place.agentId, messageId: place.messageId }, generic);

  const resolvedLabel = !generic
    ? label
    : preview.state === LINKED_PREVIEW.SHOWN
      ? (messagePreviewLabel(preview.preview) ?? MESSAGE_CHIP_WORDS.UNREAD)
      : MESSAGE_CHIP_WORDS.UNREAD;

  return <PlaceChip place={place} label={resolvedLabel} drawnLabel={drawnLabel} {...chip} />;
}

function InboxItemChip({
  place,
  ...chip
}: {
  href: string;
  place: InboxItemPlace;
  workspace: string;
  label: string | undefined;
  doors: MentionDoors;
}): React.JSX.Element {
  const title = useInboxItemTitle(place);

  const read =
    title === undefined
      ? undefined
      : (known: KnownNames): KnownNames => ({
          ...known,
          inboxItems: new Map([...known.inboxItems, [place.itemId, title]]),
        });

  return <PlaceChip place={place} read={read} {...chip} />;
}

function NumberedLinkChip({
  href,
  read,
  label,
  doors,
}: {
  href: string;
  read: ReadLink;
  label: string;
  doors: MentionDoors;
}): React.JSX.Element {
  const taskId = useNumberedTaskId(read.workspace, taskNumberOf(read.place));
  const bare = isBareLink(label, href);

  const byId =
    taskId === undefined ? undefined : linkOf(withTaskId(read.place, taskId), read.workspace);

  const found =
    byId === undefined ? undefined : linkChipOf(bare ? byId : label, byId, doors.place.repository);

  if (found?.kind === LINK_CHIP.MENTION) {
    return (
      <MentionChip
        mention={found.mention}
        target={href}
        name={found.name}
        doors={doors}
        bare={bare}
      />
    );
  }

  return (
    <PlaceChip
      href={href}
      place={read.place}
      workspace={read.workspace}
      label={bare ? undefined : mentionName(label.trim())}
      doors={doors}
    />
  );
}

const MENTION_KIND_PLACE = "place";

function pageDoors(doors: MentionDoors, href: string): MentionDoors {
  const repository = doors.place.repository === null ? pageRepositoryOf(href) : undefined;

  if (repository === undefined) return doors;

  return { ...doors, place: { ...doors.place, repository }, onOpenFile: undefined };
}

export function linkChip(
  href: string,
  label: string,
  doors: MentionDoors,
  at?: MarkdownSpan | undefined,
  after?: ReactNode,
): React.JSX.Element | undefined {
  const chip = chipOfLink(href, label, doors, { at, after, drawnLabel: undefined });

  return chip === undefined ? undefined : (
    <WrittenAs label={label} href={href}>
      {chip}
    </WrittenAs>
  );
}

export function drawnLinkChip(
  href: string,
  label: string,
  drawnLabel: ReactNode,
  doors: MentionDoors,
  threadRoot?: string | undefined,
): React.JSX.Element | undefined {
  const chip = chipOfLink(href, label, doors, {
    at: undefined,
    after: undefined,
    drawnLabel,
    threadRoot,
  });

  return chip === undefined ? undefined : (
    <WrittenAs label={label} href={href}>
      {chip}
    </WrittenAs>
  );
}

export function fileChip(written: string, doors: MentionDoors, state?: ReactNode): ReactNode {
  const repository = doors.place.repository;
  const path = checkoutRelativePath(written);

  if (repository === null || path === undefined) return undefined;
  const target = encodeMention({ kind: MENTION_KIND.FILE, path }, doors.place);
  const found = linkChipOf(target, target, repository);

  if (found?.kind !== LINK_CHIP.MENTION || found.mention.kind !== MENTION_KIND.FILE)
    return undefined;

  return (
    <MentionChip
      mention={found.mention}
      target={target}
      name={found.name}
      doors={pageDoors(doors, target)}
      bare
      state={state}
    />
  );
}

interface ChipDrawing {
  readonly at: MarkdownSpan | undefined;
  readonly after: ReactNode;
  readonly drawnLabel: ReactNode;
  readonly threadRoot?: string | undefined;
}

function chipOfLink(
  href: string,
  label: string,
  doors: MentionDoors,
  { at, after, drawnLabel, threadRoot }: ChipDrawing,
): React.JSX.Element | undefined {
  const bare = isBareLink(label, href);
  const placed = pageDoors(doors, href);
  const chip = linkChipOf(label, href, placed.place.repository);

  if (chip === undefined) return undefined;

  if (chip.kind === LINK_CHIP.MENTION) {
    if (chip.mention.kind === MENTION_KIND.DATE) {
      return <WrittenDateChip date={chip.mention} at={at} place={doors.place} />;
    }

    return (
      <MentionChip
        mention={chip.mention}
        target={href}
        name={chip.name}
        doors={placed}
        bare={bare}
        state={after}
      />
    );
  }

  const read = chip.link;

  if (taskNumberOf(read.place) !== undefined) {
    return <NumberedLinkChip href={href} read={read} label={label} doors={placed} />;
  }

  if (read.place.kind === LINK_DESTINATION.INBOX_ITEM) {
    return (
      <InboxItemChip
        href={href}
        place={read.place}
        workspace={read.workspace}
        label={chip.name}
        doors={placed}
      />
    );
  }

  if (read.place.kind === LINK_DESTINATION.MESSAGE) {
    return (
      <MessageChip
        href={href}
        place={read.place}
        workspace={read.workspace}
        label={chip.name}
        doors={placed}
        drawnLabel={drawnLabel}
      />
    );
  }

  if (
    read.place.kind === LINK_DESTINATION.AUTOMATION ||
    read.place.kind === LINK_DESTINATION.AUTOMATION_RUN
  ) {
    return (
      <LinkAutomations workspace={read.workspace}>
        <PlaceChip
          href={href}
          place={read.place}
          workspace={read.workspace}
          label={chip.name}
          doors={placed}
        />
      </LinkAutomations>
    );
  }

  return (
    <PlaceChip
      href={href}
      place={read.place}
      workspace={read.workspace}
      label={chip.name}
      doors={placed}
      drawnLabel={drawnLabel}
      threadRoot={threadRoot}
    />
  );
}

export const ORIGIN_CHIP = "agent-origin-chip inline-flex min-w-0 max-w-full";

export const CHIP_OR_LINK_FRAME = {
  BARE: "bare",
  ORIGIN: "origin",
  SUBJECT: "subject",
} as const;

export type ChipOrLinkFrame = (typeof CHIP_OR_LINK_FRAME)[keyof typeof CHIP_OR_LINK_FRAME];

export function ChipOrLink({
  href,
  words,
  doors,
  onOpen,
  frame = CHIP_OR_LINK_FRAME.BARE,
}: {
  href: string;
  words: string;
  doors?: MentionDoors | undefined;
  onOpen?: ((href: string) => void) | undefined;
  frame?: ChipOrLinkFrame;
}): ReactNode {
  const openLink = useOpenLink();
  const chip = doors === undefined ? undefined : linkChip(href, words, doors);

  if (chip !== undefined) {
    return frame === CHIP_OR_LINK_FRAME.BARE ? chip : <span className={ORIGIN_CHIP}>{chip}</span>;
  }

  const link = (
    <TextLink
      href={href}
      look={TEXT_LINK_LOOK.UNDERLINED}
      onClick={(event) => {
        event.preventDefault();
        (onOpen ?? openLink)(href);
      }}
    >
      {words}
    </TextLink>
  );

  switch (frame) {
    case CHIP_OR_LINK_FRAME.BARE:
      return link;
    case CHIP_OR_LINK_FRAME.ORIGIN:
      return <span className={ORIGIN_CHIP}>{link}</span>;
    case CHIP_OR_LINK_FRAME.SUBJECT:
      return (
        <OneLine className="agent-origin-subject" words={words}>
          {link}
        </OneLine>
      );
  }
}

export function mentionLinkDrawer(doors: MentionDoors): LinkDrawer {
  return (href, label, at) => linkChip(href, label, doors, at);
}

export interface PastedNames {
  readonly known: KnownNames;
  readonly taskIdOf: NumberedTaskIdOf;
  readonly taskId: string | undefined;
  readonly text: () => string;
}

function pastedName(
  mention: Mention,
  said: string,
  names: PastedNames,
  repository: string | null,
): string {
  if (mention.kind !== MENTION_KIND.SECTION)
    return chipName(mention, said, true, names.known, undefined, undefined, repository);

  if (mention.taskId !== names.taskId) return said;
  const headings = descriptionSections(names.text()).map((section) => section.heading);

  return headings[sectionAnchors(headings).indexOf(mention.anchor)] ?? said;
}

function byTaskId(words: string, taskIdOf: NumberedTaskIdOf): string {
  const read = readLink(words.trim());
  const number = read === undefined ? undefined : taskNumberOf(read.place);

  if (read === undefined || number === undefined) return words;
  const taskId = taskIdOf({ workspace: read.workspace, number });

  return taskId === undefined ? words : linkOf(withTaskId(read.place, taskId), read.workspace);
}

function pastedTarget(mention: Mention, address: string, place: MentionPlace): string {
  if (mention.kind === MENTION_KIND.FILE || mention.kind === MENTION_KIND.FOLDER) return address;

  if (mention.kind === MENTION_KIND.PERSON && readLink(address)?.workspace !== place.workspace) {
    return address;
  }

  return encodeMention(mention, place);
}

export function pastedMentionNode(
  words: string,
  place: MentionPlace,
  names: PastedNames,
): MentionNode | undefined {
  const address = byTaskId(words, names.taskIdOf).trim();
  const chip = pastedLinkChip(address, place.repository);

  if (chip === undefined) return undefined;

  if (chip.kind === LINK_CHIP.PLACE) {
    return { name: placeChipLook(chip.link.place, undefined, names.known).name, target: address };
  }

  return {
    name: pastedName(chip.mention, chip.name, names, place.repository),
    target: pastedTarget(chip.mention, address, place),
  };
}

export interface MentionNodeEdit {
  readonly node: MentionNodeDoors;
  readonly pickDate: (opening: DatePickerOpening) => void;
}

function datePicked(
  node: MentionNodeDoors,
  was: DateSpan,
  picked: DatePicked,
  place: MentionPlace,
): void {
  if (picked.how === DATE_PICKER_CLOSE.CLEAR) {
    node.remove();

    return;
  }

  const keyed = picked.how === DATE_PICKER_CLOSE.KEY;
  const { date } = picked;

  const moved =
    picked.changed &&
    date !== undefined &&
    (date.start !== was.start || date.end !== was.end || picked.zonePicked);

  if (moved) node.rename(dateMentionNode(date, place, picked.zone), keyed);
  else if (keyed) node.focusAfter();
}

export function MentionNodeChip({
  mention,
  doors,
  edit,
}: {
  mention: MentionNode;
  doors: MentionDoors;
  edit?: MentionNodeEdit | undefined;
}): React.JSX.Element {
  return (
    <InlineRefFitScope fit={INLINE_REF_FIT.FLOW}>
      <NodeChip mention={mention} doors={doors} edit={edit} />
    </InlineRefFitScope>
  );
}

function NodeChip({
  mention,
  doors,
  edit,
}: {
  mention: MentionNode;
  doors: MentionDoors;
  edit: MentionNodeEdit | undefined;
}): React.JSX.Element {
  const written = mention.label ?? `${MENTION_SIGIL}${mention.name}`;
  const chip = linkChipOf(written, mention.target, doors.place.repository);

  if (chip?.kind !== LINK_CHIP.MENTION || chip.mention.kind !== MENTION_KIND.DATE) {
    return linkChip(mention.target, written, doors) ?? <>{written}</>;
  }

  const date = chip.mention;

  return (
    <DateChip
      date={date}
      onPick={
        edit === undefined
          ? undefined
          : (at) =>
              edit.pickDate({
                at,
                date,
                onClose: (picked) => datePicked(edit.node, date, picked, doors.place),
              })
      }
    />
  );
}
