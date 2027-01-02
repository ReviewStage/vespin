import {
  githubAvatarAt,
  githubUserAvatarUrl,
  PERSON_PICTURE_PIXELS,
} from "@repo/features/account-picture";
import {
  GITHUB_APPROVAL_WORDS,
  GITHUB_HELD_WORDS,
  type GitHubHeldElsewhere,
  githubApprovalPending,
  githubHeldElsewhere,
  githubHeldVerb,
} from "@repo/features/github-held-elsewhere";
import { GITHUB_ACCESS, type GitHubAccess } from "@repo/features/github-repositories-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { andList, VERB } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue, standingHolds } from "@repo/host/held-read";
import {
  ALIGN,
  ANNOUNCE,
  AVATAR_OUTLINE,
  AVATAR_SIZE,
  Avatar,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  CARD_CORNER,
  CARD_LOOK,
  CARD_PADDING,
  CARD_SHADOW,
  Card,
  ErrorLine,
  GAP,
  Inline,
  JUSTIFY,
  MARK_PROVIDER,
  NoticeCard,
  PROVIDER_MARK_SIZE,
  ProviderButton,
  ProviderMark,
  SPINNER_MEANS,
  SPINNER_SIZE,
  Spinner,
  Stack,
  TEXT_BUTTON_LINES,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextButton,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { refusedShown } from "../failure-report.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import { GitHubTokenPaste, useGitHubTokenSave } from "../settings/github-dialog.js";
import {
  AppRepositories,
  RepositoryAccessBar,
  SelectionRefusal,
  TokenRepositoryChecklist,
  useHeldToken,
  useRepositorySelection,
} from "../settings/github-repositories.js";
import { replayMaskedError } from "../settings/marks.js";
import { TOKEN_REPOSITORIES_READ } from "../settings/workspace-token-repositories.js";
import { selectWorkspaces, useAppStateSlice } from "../use-app-state.js";

const WORDS = {
  INSTALL: "Install on GitHub",
  CONNECT_DIFFERENT: "Connect a different account",
  TOKEN_INSTEAD: "Use a personal access token instead",
  TOKEN_QUIET: "Use a personal access token",
  CONNECT_FAILED: "Couldn't connect GitHub",
  OPENING: "Opening GitHub",
  WAITING: "Waiting for GitHub",
  OPEN_AGAIN: "Open GitHub again",
} as const;

export function useHeldElsewhere(workspaceId: string): readonly GitHubHeldElsewhere[] {
  return githubHeldElsewhere(useAppStateSlice(selectWorkspaces) ?? [], workspaceId);
}

function HeldElsewhereNotice({
  workspaceId,
  held,
}: {
  workspaceId: string;
  held: GitHubHeldElsewhere;
}): React.JSX.Element {
  const moveGitHub = useMutation(actMutation(ACT_KIND.WORKSPACE_GITHUB_MOVE));
  const refusal = moveGitHub.error?.message;

  return (
    <Stack gap={GAP.CONTROL}>
      <NoticeCard
        glyph={<ProviderMark provider={MARK_PROVIDER.GITHUB} />}
        title={
          <>
            <ReplayPrivate>{andList(held.logins)}</ReplayPrivate>
            {githubHeldVerb(held)}
            <ReplayPrivate>{held.name}</ReplayPrivate>
          </>
        }
        line={
          held.canMove ? (
            GITHUB_HELD_WORDS.MOVE_LINE
          ) : (
            <>
              {GITHUB_HELD_WORDS.HELD_LINE.LEAD}
              <ReplayPrivate>{held.name}</ReplayPrivate>
              {GITHUB_HELD_WORDS.HELD_LINE.TAIL}
            </>
          )
        }
        actions={
          held.canMove ? (
            <Button
              variant={BUTTON_VARIANT.OUTLINE}
              busy={moveGitHub.isPending}
              busyLabel={GITHUB_HELD_WORDS.MOVING}
              onClick={() =>
                moveGitHub.mutate({ workspaceId, sourceWorkspaceId: held.workspaceId })
              }
            >
              {GITHUB_HELD_WORDS.MOVE_PREFIX}
              <ReplayPrivate>{held.name}</ReplayPrivate>
            </Button>
          ) : undefined
        }
      />
      <ErrorLine
        error={replayMaskedError(refusedShown(refusal, FAILURE_SURFACE.WORKSPACE_GITHUB))}
      />
    </Stack>
  );
}

function HeldElsewhereNotices({ workspaceId }: { workspaceId: string }): React.JSX.Element | null {
  const held = useHeldElsewhere(workspaceId);

  if (held.length === 0) return null;

  return (
    <>
      {held.map((one) => (
        <HeldElsewhereNotice key={one.workspaceId} workspaceId={workspaceId} held={one} />
      ))}
    </>
  );
}

export function useGitHubApprovalPending(workspaceId: string | undefined): boolean {
  const workspace = useAppStateSlice(selectWorkspaces)?.find(({ id }) => id === workspaceId);

  return workspace !== undefined && githubApprovalPending(workspace);
}

function GitHubMoveCard({
  held,
  destination,
  busy,
  disabled,
  onMove,
}: {
  held: GitHubHeldElsewhere;
  destination: string;
  busy: boolean;
  disabled: boolean;
  onMove: () => void;
}): React.JSX.Element {
  const accountId = useId();
  const pictures = useRepositoryPictures();
  const [login] = held.logins;

  return (
    <Card look={CARD_LOOK.TINT} padding={CARD_PADDING.NONE} shadow={CARD_SHADOW.NONE}>
      <Stack gap={GAP.BLOCK} className="p-ui-16 pointer-coarse:p-ui-12">
        <Inline justify={JUSTIFY.BETWEEN} wrap={false}>
          <Inline gap={GAP.BLOCK} wrap={false} className="pointer-coarse:gap-ui-8">
            <ReplayPrivate>
              {login !== undefined && held.logins.length === 1 ? (
                <Avatar
                  name={login}
                  src={
                    pictures
                      ? githubAvatarAt(githubUserAvatarUrl({ login }), PERSON_PICTURE_PIXELS)
                      : undefined
                  }
                  size={AVATAR_SIZE.CARD}
                  outline={AVATAR_OUTLINE.SQUARE}
                  decorative
                />
              ) : (
                <ProviderMark provider={MARK_PROVIDER.GITHUB} size={PROVIDER_MARK_SIZE.ROW} />
              )}
            </ReplayPrivate>
            <Stack gap={GAP.NONE} id={accountId}>
              <Text variant={TEXT_VARIANT.SECTION}>
                <ReplayPrivate>{andList(held.logins)}</ReplayPrivate>
              </Text>
              <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
                From <ReplayPrivate>{held.name}</ReplayPrivate>
              </Text>
            </Stack>
          </Inline>
          <Button
            variant={BUTTON_VARIANT.INK}
            aria-describedby={accountId}
            busy={busy}
            busyLabel={GITHUB_HELD_WORDS.MOVING}
            disabled={disabled}
            onClick={onMove}
          >
            Move here
          </Button>
        </Inline>
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          Repositories move to <ReplayPrivate>{destination}</ReplayPrivate>.
        </Text>
      </Stack>
    </Card>
  );
}

const APPROVAL_ACTION = {
  CHECK: "check",
  ANOTHER: "another",
} as const;

type ApprovalAction = (typeof APPROVAL_ACTION)[keyof typeof APPROVAL_ACTION];

export function AppInstall({
  workspaceId,
  onTokenInstead,
}: {
  workspaceId: string;
  onTokenInstead?: (() => void) | undefined;
}): React.JSX.Element {
  const workspaces = useAppStateSlice(selectWorkspaces) ?? [];
  const workspace = workspaces.find(({ id }) => id === workspaceId);
  const held = githubHeldElsewhere(workspaces, workspaceId);
  const movable = held.filter((one) => one.canMove);
  const readOnlyHeld = held.filter((one) => !one.canMove);
  const connectGitHub = useMutation(actMutation(ACT_KIND.WORKSPACE_GITHUB_CONNECT));
  const moveGitHub = useMutation(actMutation(ACT_KIND.WORKSPACE_GITHUB_MOVE));
  const [opened, setOpened] = useState(false);
  const [approvalAction, setApprovalAction] = useState<ApprovalAction | undefined>(undefined);
  const refusal = moveGitHub.error?.message ?? connectGitHub.error?.message;
  const connectRefusal = connectGitHub.error?.message;

  const install = (action?: ApprovalAction) => {
    moveGitHub.reset();
    setApprovalAction(action);
    void connectGitHub.mutateAsync({ workspaceId }).then(
      () => {
        setOpened(true);
        setApprovalAction(undefined);
      },
      () => setApprovalAction(undefined),
    );
  };

  const shownRefusal = replayMaskedError(refusedShown(refusal, FAILURE_SURFACE.WORKSPACE_GITHUB));

  const shownConnectRefusal = replayMaskedError(
    refusedShown(connectRefusal, FAILURE_SURFACE.WORKSPACE_GITHUB),
  );

  const error = <ErrorLine error={shownRefusal} />;

  const tokenGate =
    onTokenInstead === undefined ? null : (
      <Button variant={BUTTON_VARIANT.OUTLINE} size={BUTTON_SIZE.GATE} onClick={onTokenInstead}>
        {WORDS.TOKEN_INSTEAD}
      </Button>
    );

  const tokenSubtle =
    onTokenInstead === undefined ? null : (
      <Stack align={ALIGN.CENTER}>
        <Button variant={BUTTON_VARIANT.SUBTLE} onClick={onTokenInstead}>
          {WORDS.TOKEN_INSTEAD}
        </Button>
      </Stack>
    );

  if (workspace !== undefined && githubApprovalPending(workspace)) {
    const busy = connectGitHub.isPending;

    return (
      <Stack gap={GAP.CONTROL}>
        <Card look={CARD_LOOK.WELL} corner={CARD_CORNER.CARD} padding={CARD_PADDING.COMPACT}>
          <Stack gap={GAP.CONTROL}>
            <Inline gap={GAP.ICON} align={ALIGN.CENTER} wrap={false}>
              <span
                className="inline-flex flex-none text-attention [&>svg]:size-control-icon"
                aria-hidden="true"
              >
                <GLYPH.TIME />
              </span>
              <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.LABEL}>
                {GITHUB_APPROVAL_WORDS.WAITING}
              </Text>
            </Inline>
            <Text as={TEXT_ELEMENT.P} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
              {GITHUB_APPROVAL_WORDS.EXPLANATION}
            </Text>
            <Inline gap={GAP.CONTROL} align={ALIGN.CENTER}>
              <Button
                variant={BUTTON_VARIANT.OUTLINE}
                size={BUTTON_SIZE.COMPACT}
                busy={busy && approvalAction === APPROVAL_ACTION.CHECK}
                busyLabel={WORDS.OPENING}
                disabled={busy && approvalAction !== APPROVAL_ACTION.CHECK}
                onClick={() => install(APPROVAL_ACTION.CHECK)}
              >
                {GITHUB_APPROVAL_WORDS.CHECK}
              </Button>
              <Button
                variant={BUTTON_VARIANT.SUBTLE}
                size={BUTTON_SIZE.COMPACT}
                busy={busy && approvalAction === APPROVAL_ACTION.ANOTHER}
                busyLabel={WORDS.OPENING}
                disabled={busy && approvalAction !== APPROVAL_ACTION.ANOTHER}
                onClick={() => install(APPROVAL_ACTION.ANOTHER)}
              >
                {GITHUB_APPROVAL_WORDS.CHOOSE_ANOTHER}
              </Button>
            </Inline>
          </Stack>
        </Card>
        <HeldElsewhereNotices workspaceId={workspaceId} />
        {tokenSubtle}
        {error}
      </Stack>
    );
  }

  if (opened && shownConnectRefusal !== undefined) {
    return (
      <Stack gap={GAP.CONTROL}>
        <HeldElsewhereNotices workspaceId={workspaceId} />
        <Card look={CARD_LOOK.WELL} corner={CARD_CORNER.CARD} padding={CARD_PADDING.COMPACT}>
          <Stack gap={GAP.TIGHT}>
            <Inline justify={JUSTIFY.BETWEEN} align={ALIGN.CENTER} gap={GAP.CONTROL}>
              <Inline gap={GAP.ICON} align={ALIGN.CENTER} wrap={false}>
                <span
                  className="inline-flex flex-none text-danger [&>svg]:size-control-icon"
                  aria-hidden="true"
                >
                  <GLYPH.FAILED />
                </span>
                <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.LABEL} tone={TEXT_TONE.DANGER}>
                  {WORDS.CONNECT_FAILED}
                </Text>
              </Inline>
              <Button
                variant={BUTTON_VARIANT.OUTLINE}
                size={BUTTON_SIZE.COMPACT}
                busy={connectGitHub.isPending}
                busyLabel={WORDS.OPENING}
                onClick={() => install()}
              >
                {VERB.TRY_AGAIN}
              </Button>
            </Inline>
            <ErrorLine level={ANNOUNCE.ALERT} error={shownConnectRefusal} />
          </Stack>
        </Card>
        {tokenSubtle}
      </Stack>
    );
  }

  if (opened) {
    return (
      <Stack gap={GAP.CONTROL}>
        <HeldElsewhereNotices workspaceId={workspaceId} />
        <Card look={CARD_LOOK.WELL} corner={CARD_CORNER.CARD} padding={CARD_PADDING.COMPACT}>
          <Inline justify={JUSTIFY.BETWEEN} align={ALIGN.CENTER} gap={GAP.CONTROL}>
            <Inline gap={GAP.ICON} align={ALIGN.CENTER} wrap={false}>
              <Spinner
                label={WORDS.WAITING}
                size={SPINNER_SIZE.INLINE}
                delay={false}
                means={SPINNER_MEANS.PROGRESS}
              />
              <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.LABEL} aria-hidden="true">
                {WORDS.WAITING}
              </Text>
            </Inline>
            <Button
              variant={BUTTON_VARIANT.OUTLINE}
              size={BUTTON_SIZE.COMPACT}
              busy={connectGitHub.isPending}
              busyLabel={WORDS.OPENING}
              onClick={() => install()}
            >
              {WORDS.OPEN_AGAIN}
            </Button>
          </Inline>
        </Card>
        {tokenSubtle}
      </Stack>
    );
  }

  if (workspace !== undefined && movable.length > 0) {
    const movingFrom = moveGitHub.isPending ? moveGitHub.variables.sourceWorkspaceId : undefined;

    return (
      <Stack gap={GAP.FIELD}>
        <Stack gap={GAP.BLOCK}>
          {movable.map((one) => (
            <GitHubMoveCard
              key={one.workspaceId}
              held={one}
              destination={workspace.name}
              busy={movingFrom === one.workspaceId}
              disabled={
                connectGitHub.isPending || (moveGitHub.isPending && movingFrom !== one.workspaceId)
              }
              onMove={() => moveGitHub.mutate({ workspaceId, sourceWorkspaceId: one.workspaceId })}
            />
          ))}
          {readOnlyHeld.map((one) => (
            <HeldElsewhereNotice key={one.workspaceId} workspaceId={workspaceId} held={one} />
          ))}
          {error}
          <Button
            variant={BUTTON_VARIANT.OUTLINE}
            size={BUTTON_SIZE.GATE}
            icon={<ProviderMark provider={MARK_PROVIDER.GITHUB} size={PROVIDER_MARK_SIZE.ICON} />}
            busy={connectGitHub.isPending}
            busyLabel={WORDS.OPENING}
            disabled={moveGitHub.isPending}
            onClick={() => install()}
          >
            {WORDS.CONNECT_DIFFERENT}
          </Button>
        </Stack>
        {onTokenInstead === undefined ? null : (
          <Text
            variant={TEXT_VARIANT.CAPTION}
            tone={TEXT_TONE.MUTED}
            className="text-center"
            inert={moveGitHub.isPending || connectGitHub.isPending}
          >
            <TextButton lines={TEXT_BUTTON_LINES.WHOLE} onClick={onTokenInstead}>
              {WORDS.TOKEN_QUIET}
            </TextButton>
          </Text>
        )}
      </Stack>
    );
  }

  return (
    <Stack gap={GAP.CONTROL}>
      <HeldElsewhereNotices workspaceId={workspaceId} />
      <ProviderButton
        provider={MARK_PROVIDER.GITHUB}
        name="GitHub"
        words={WORDS.INSTALL}
        primary
        busy={connectGitHub.isPending}
        busyLabel={WORDS.OPENING}
        onPress={() => install()}
      />
      {tokenGate}
      {error}
    </Stack>
  );
}

export interface GitHubReached {
  readonly access: GitHubAccess | undefined;
  readonly known: boolean;
  readonly save?: (() => Promise<boolean>) | undefined;
}

export function useGitHubReached() {
  const [reached, setReached] = useState<GitHubReached | undefined>(undefined);
  const [saving, setSaving] = useState(false);

  const saveThen = (onward: () => void, onRefused?: () => void) => {
    if (reached?.save === undefined) return onward();
    setSaving(true);
    void reached.save().then((saved) => {
      setSaving(false);

      if (saved) onward();
      else onRefused?.();
    });
  };

  return {
    reached,
    onReached: setReached,
    ready: saving || reached?.access !== undefined || reached?.save !== undefined,
    saving,
    saveThen,
  };
}

export function GitHubSetup({
  workspaceId,
  onReached,
}: {
  workspaceId: string;
  onReached: (reached: GitHubReached) => void;
}): React.JSX.Element {
  const selection = useRepositorySelection(workspaceId);
  const { listing, tokens, app, token, changed } = selection;
  const [chosen, setChosen] = useState<GitHubAccess | undefined>(undefined);
  const saveToken = useGitHubTokenSave();
  const saveNow = useRef(selection.save);

  useEffect(() => {
    saveNow.current = selection.save;
  });

  const access =
    app.checked.length > 0
      ? GITHUB_ACCESS.APP
      : token.checked.length > 0
        ? GITHUB_ACCESS.TOKEN
        : undefined;

  const known = standingHolds(listing.standing) && tokens.read === TOKEN_REPOSITORIES_READ.READY;

  useEffect(() => {
    onReached({ access, known, save: changed ? () => saveNow.current() : undefined });
  }, [access, known, changed, onReached]);
  const installed = heldValue(listing)?.installed === true && app.rows.length > 0;
  const held = useHeldToken();
  const onTokenAlone = !installed && (held === true || token.checked.length > 0);
  const opening = onTokenAlone ? GITHUB_ACCESS.TOKEN : GITHUB_ACCESS.APP;

  const read =
    held !== undefined &&
    listing.standing !== HELD_STANDING.NEVER &&
    tokens.read !== TOKEN_REPOSITORIES_READ.READING;

  useEffect(() => {
    if (read) setChosen((was) => was ?? opening);
  }, [read, opening]);
  const tab = chosen ?? opening;

  return (
    <Stack gap={GAP.FIELD}>
      <RepositoryAccessBar selection={selection} value={tab} onChange={setChosen} />
      {tab === GITHUB_ACCESS.TOKEN ? (
        held === true ? (
          <TokenRepositoryChecklist selection={selection} />
        ) : (
          <GitHubTokenPaste onSave={saveToken} />
        )
      ) : installed ? (
        <AppRepositories workspaceId={workspaceId} selection={selection} />
      ) : (
        <AppInstall workspaceId={workspaceId} />
      )}
      <SelectionRefusal selection={selection} />
    </Stack>
  );
}
