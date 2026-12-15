import { COMPOSER_DRAFT_PLACE } from "@repo/features/composer-draft-wire";
import {
  DRAFTS_AND_SENT_WORDS,
  DRAFTS_SENT_WORDS,
  DRAFTS_TAB,
  DRAFTS_TAB_WORDS,
  type DraftsTab,
  draftPickSummary,
  draftPlaceTitle,
  initialDraftsTab,
  type ListedComposerDraft,
  sentPlaceTitle,
  sentPreviewText,
  unsentAgentId,
  unsentCanRetry,
  unsentPlaceTitle,
  unsentPreviewText,
  unsentStatusLine,
} from "@repo/features/drafts-sent-model";
import type { SentRow } from "@repo/features/sent-wire";
import { UNSENT_SEND_KIND, UNSENT_SEND_STATE, type UnsentSend } from "@repo/features/unsent-sends";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import {
  ConfirmAsk,
  DraftRow,
  EmptyState,
  GLYPH,
  LIST_LOOK,
  type ListScopes,
  ListSection,
  RowForEach,
  RowList,
  Screen,
  SentMessageRow,
  UnsentMessageRow,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { useMemo, useState } from "react";
import { useChosenWorkspace } from "../chosen-workspace.js";
import {
  agentLookOf,
  agentPlaceName,
  findWorkspaceInboxItem,
  useDraftsSentActions,
  useDraftsSentAgents,
  useDraftsSentInboxItems,
  useSentMessages,
  useWorkspaceDrafts,
  useWorkspaceUnsentSends,
} from "../drafts/use-drafts-sent.js";
import { appStateQuery } from "../host/app-state-query.js";

function draftKey(draft: ListedComposerDraft): string {
  return draft.placeKey;
}

function unsentKey(send: UnsentSend): string {
  return send.key;
}

function sentKey(sent: SentRow): string {
  return sent.id;
}

function draftsTabs(
  tab: DraftsTab,
  draftCount: number,
  unsentCount: number,
  setTab: (next: DraftsTab) => void,
): ListScopes {
  return {
    label: DRAFTS_SENT_WORDS.TABS,
    scopes: [
      {
        label: DRAFTS_TAB_WORDS[DRAFTS_TAB.DRAFTS],
        count: draftCount > 0 ? draftCount : undefined,
        selected: tab === DRAFTS_TAB.DRAFTS,
        onPress: () => setTab(DRAFTS_TAB.DRAFTS),
      },
      {
        label: DRAFTS_TAB_WORDS[DRAFTS_TAB.UNSENT],
        count: unsentCount > 0 ? unsentCount : undefined,
        selected: tab === DRAFTS_TAB.UNSENT,
        onPress: () => setTab(DRAFTS_TAB.UNSENT),
      },
      {
        label: DRAFTS_TAB_WORDS[DRAFTS_TAB.SENT],
        selected: tab === DRAFTS_TAB.SENT,
        onPress: () => setTab(DRAFTS_TAB.SENT),
      },
    ],
  };
}

export function DraftsScreen() {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(workspaces);
  const workspaceId = chosen?.id;
  const inboxItems = useDraftsSentInboxItems();
  const unsent = useWorkspaceUnsentSends(workspaceId, inboxItems);
  const [tab, setTab] = useState<DraftsTab>(() => initialDraftsTab(unsent.failedCount));
  const [deleting, setDeleting] = useState<ListedComposerDraft | undefined>(undefined);

  const drafts = useWorkspaceDrafts(workspaceId);
  const sent = useSentMessages(workspaceId, tab === DRAFTS_TAB.SENT);
  const agents = useDraftsSentAgents(drafts, sent.messages, unsent.all, inboxItems);
  const actions = useDraftsSentActions(workspaceId, inboxItems);

  const scopes = draftsTabs(tab, drafts.length, unsent.totalCount, setTab);

  const draftsByKey = useMemo(
    () => new Map(drafts.map((draft) => [draft.placeKey, draft])),
    [drafts],
  );

  const unsentByKey = useMemo(
    () => new Map(unsent.all.map((send) => [send.key, send])),
    [unsent.all],
  );

  const sentById = useMemo(
    () => new Map(sent.messages.map((row) => [row.id, row])),
    [sent.messages],
  );

  const asked = deleting !== undefined && draftsByKey.has(deleting.placeKey) ? deleting : undefined;

  const empty =
    tab === DRAFTS_TAB.DRAFTS ? (
      drafts.length === 0 ? (
        <EmptyState
          title={DRAFTS_SENT_WORDS.NO_DRAFTS}
          description={DRAFTS_SENT_WORDS.NO_DRAFTS_LINE}
          symbol={GLYPH.DRAFTS_AND_SENT}
        />
      ) : undefined
    ) : tab === DRAFTS_TAB.UNSENT ? (
      unsent.totalCount === 0 ? (
        <EmptyState
          title={DRAFTS_SENT_WORDS.NO_UNSENT}
          description={DRAFTS_SENT_WORDS.NO_UNSENT_LINE}
          symbol={GLYPH.DRAFTS_AND_SENT}
        />
      ) : undefined
    ) : sent.failed ? (
      <EmptyState
        title={DRAFTS_SENT_WORDS.SENT_UNREAD}
        symbol={GLYPH.FAILED}
        readFailed
        retry={sent.retry}
      />
    ) : sent.loading ? (
      <EmptyState title={DRAFTS_SENT_WORDS.READING_SENT} symbol={GLYPH.DRAFTS_AND_SENT} loading />
    ) : sent.messages.length === 0 ? (
      <EmptyState
        title={DRAFTS_SENT_WORDS.NO_SENT}
        description={DRAFTS_SENT_WORDS.NO_SENT_LINE}
        symbol={GLYPH.DRAFTS_AND_SENT}
      />
    ) : undefined;

  const renderUnsentRow = (send: UnsentSend) => {
    const item =
      send.kind === UNSENT_SEND_KIND.INBOX_MESSAGE
        ? findWorkspaceInboxItem(inboxItems, send.itemId, undefined, send.taskId)
        : undefined;

    const agentId = unsentAgentId(send, item?.agentId);
    const agent = agentId === undefined ? undefined : agents.get(agentId);
    const failed = send.state === UNSENT_SEND_STATE.FAILED;

    const canRetry =
      unsentCanRetry(send) &&
      !(
        send.kind === UNSENT_SEND_KIND.INBOX_MESSAGE &&
        send.startsThread === true &&
        item === undefined
      );

    return (
      <UnsentMessageRow
        id={send.key}
        state={send.state}
        place={agentPlaceName(agent, null)}
        context={unsentPlaceTitle(send, item?.title)}
        body={unsentPreviewText(send)}
        status={unsentStatusLine(send)}
        at={send.at}
        attachmentCount={send.kind === UNSENT_SEND_KIND.INBOX_MESSAGE ? send.files : 0}
        agent={agentLookOf(agent)}
        retrying={actions.retryingUnsent.has(send.key)}
        onOpen={() => actions.openUnsent(send)}
        onRetry={canRetry ? () => actions.retryUnsent(send) : undefined}
        onDiscard={failed ? () => actions.discardUnsent(send) : undefined}
        onOpenAgent={agentId === undefined ? undefined : () => actions.openAgent(agentId)}
      />
    );
  };

  return (
    <>
      <Stack.Screen options={{ title: DRAFTS_AND_SENT_WORDS, headerLargeTitleEnabled: false }} />
      <Screen>
        <RowList
          look={LIST_LOOK.PLAIN}
          barStands
          scopes={scopes}
          empty={empty}
          onRefresh={tab === DRAFTS_TAB.SENT ? sent.retry : undefined}
          onSelect={(id) => {
            if (tab === DRAFTS_TAB.DRAFTS) {
              const draft = draftsByKey.get(id);

              if (draft !== undefined) actions.openDraft(draft);
            } else if (tab === DRAFTS_TAB.UNSENT) {
              const send = unsentByKey.get(id);

              if (send !== undefined) actions.openUnsent(send);
            } else {
              const row = sentById.get(id);

              if (row !== undefined) actions.openSent(row);
            }
          }}
        >
          {tab === DRAFTS_TAB.DRAFTS && drafts.length > 0 ? (
            <ListSection>
              <RowForEach data={drafts} keyOf={draftKey}>
                {(draft) => {
                  const agent = agents.get(draft.place.agentId);

                  const item =
                    draft.place.kind === COMPOSER_DRAFT_PLACE.INBOX
                      ? findWorkspaceInboxItem(
                          inboxItems,
                          draft.place.itemId,
                          draft.place.agentId,
                          draft.place.taskId,
                        )
                      : undefined;

                  return (
                    <DraftRow
                      id={draft.placeKey}
                      place={agentPlaceName(agent, null)}
                      context={draftPlaceTitle(draft.place, item?.title)}
                      body={draft.text}
                      picks={draftPickSummary(draft)}
                      attachmentCount={draft.attachmentCount}
                      agent={agentLookOf(agent)}
                      onEdit={() => actions.openDraft(draft)}
                      onOpenAgent={() => actions.openAgent(draft.place.agentId)}
                      onDelete={() => setDeleting(draft)}
                    />
                  );
                }}
              </RowForEach>
            </ListSection>
          ) : null}
          {tab === DRAFTS_TAB.UNSENT && unsent.failed.length > 0 ? (
            <ListSection title={DRAFTS_SENT_WORDS.UNSENT_FAILED} count={unsent.failed.length}>
              <RowForEach data={unsent.failed} keyOf={unsentKey}>
                {renderUnsentRow}
              </RowForEach>
            </ListSection>
          ) : null}
          {tab === DRAFTS_TAB.UNSENT && unsent.queued.length > 0 ? (
            <ListSection title={DRAFTS_SENT_WORDS.UNSENT_WAITING} count={unsent.queued.length}>
              <RowForEach data={unsent.queued} keyOf={unsentKey}>
                {renderUnsentRow}
              </RowForEach>
            </ListSection>
          ) : null}
          {tab === DRAFTS_TAB.SENT && sent.messages.length > 0 ? (
            <ListSection>
              <RowForEach data={sent.messages} keyOf={sentKey}>
                {(row) => {
                  const agent = agents.get(row.agentId);
                  const preview = sentPreviewText(row);

                  return (
                    <SentMessageRow
                      id={row.id}
                      place={agentPlaceName(agent, row.agentTitle)}
                      context={sentPlaceTitle(row)}
                      body={preview}
                      sentAt={row.sentAt}
                      agent={agentLookOf(agent)}
                      onOpen={() => actions.openSent(row)}
                      onCopy={() => actions.copyText(preview)}
                      onOpenAgent={() => actions.openAgent(row.agentId)}
                    />
                  );
                }}
              </RowForEach>
            </ListSection>
          ) : null}
        </RowList>
      </Screen>
      <ConfirmAsk
        title={DRAFTS_SENT_WORDS.DELETE_TITLE}
        message={DRAFTS_SENT_WORDS.DELETE_BODY}
        act={DRAFTS_SENT_WORDS.DELETE}
        destructive
        presented={asked !== undefined}
        onDismiss={() => setDeleting(undefined)}
        onAct={() => {
          if (asked === undefined) return;
          setDeleting(undefined);
          actions.deleteDraft(asked);
        }}
      />
    </>
  );
}
