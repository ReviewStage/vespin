import { COMPOSER_DRAFT_PLACE } from "@repo/features/composer-draft-wire";
import {
  DRAFTS_AND_SENT_WORDS,
  DRAFTS_SENT_WORDS,
  DRAFTS_TAB,
  DRAFTS_TAB_WORDS,
  type DraftsTab,
  draftPickSummary,
  draftPlaceTitle,
  type ListedComposerDraft,
  sentPlaceTitle,
  sentPreviewText,
} from "@repo/features/drafts-sent-model";
import type { SentRow } from "@repo/features/sent-wire";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import {
  ConfirmAsk,
  DraftRow,
  EmptyState,
  GLYPH,
  LIST_LOOK,
  type ListScopes,
  ListSection,
  type LongPressGroup,
  ROW_ACTION_TONE,
  RowForEach,
  RowList,
  Screen,
  SentMessageRow,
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
} from "../drafts/use-drafts-sent.js";
import { appStateQuery } from "../host/app-state-query.js";

function draftKey(draft: ListedComposerDraft): string {
  return draft.placeKey;
}

function sentKey(sent: SentRow): string {
  return sent.id;
}

function draftsTabs(
  tab: DraftsTab,
  draftCount: number,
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
  const [tab, setTab] = useState<DraftsTab>(DRAFTS_TAB.DRAFTS);
  const [deleting, setDeleting] = useState<ListedComposerDraft | undefined>(undefined);

  const drafts = useWorkspaceDrafts(workspaceId);
  const sent = useSentMessages(workspaceId, tab === DRAFTS_TAB.SENT);
  const agents = useDraftsSentAgents(drafts, sent.messages);
  const inboxItems = useDraftsSentInboxItems();
  const actions = useDraftsSentActions(workspaceId, agents, inboxItems);

  const scopes = draftsTabs(tab, drafts.length, setTab);

  const draftsByKey = useMemo(
    () => new Map(drafts.map((draft) => [draft.placeKey, draft])),
    [drafts],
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

                  const menu: readonly LongPressGroup[] = [
                    [
                      {
                        label: DRAFTS_SENT_WORDS.EDIT,
                        symbol: GLYPH.EDIT,
                        tone: ROW_ACTION_TONE.NEUTRAL,
                        onPress: () => actions.openDraft(draft),
                      },
                      {
                        label: DRAFTS_SENT_WORDS.OPEN_AGENT,
                        symbol: GLYPH.OPEN,
                        tone: ROW_ACTION_TONE.NEUTRAL,
                        onPress: () => actions.openAgent(draft.place.agentId),
                      },
                    ],
                    [
                      {
                        label: DRAFTS_SENT_WORDS.DELETE,
                        symbol: GLYPH.DELETE,
                        tone: ROW_ACTION_TONE.DESTRUCTIVE,
                        onPress: () => setDeleting(draft),
                      },
                    ],
                  ];

                  return (
                    <DraftRow
                      id={draft.placeKey}
                      place={agentPlaceName(agent, null)}
                      context={draftPlaceTitle(draft.place, item?.title)}
                      body={draft.text}
                      picks={draftPickSummary(draft)}
                      attachmentCount={draft.attachmentCount}
                      agent={agentLookOf(agent)}
                      menu={menu}
                      trailingActions={[
                        {
                          label: DRAFTS_SENT_WORDS.DELETE,
                          symbol: GLYPH.DELETE,
                          tone: ROW_ACTION_TONE.DESTRUCTIVE,
                          onPress: () => setDeleting(draft),
                        },
                      ]}
                    />
                  );
                }}
              </RowForEach>
            </ListSection>
          ) : null}
          {tab === DRAFTS_TAB.SENT && sent.messages.length > 0 ? (
            <ListSection>
              <RowForEach data={sent.messages} keyOf={sentKey}>
                {(row) => {
                  const agent = agents.get(row.agentId);
                  const preview = sentPreviewText(row);

                  const menu: readonly LongPressGroup[] = [
                    [
                      {
                        label: DRAFTS_SENT_WORDS.OPEN,
                        symbol: GLYPH.OPEN,
                        tone: ROW_ACTION_TONE.NEUTRAL,
                        onPress: () => actions.openSent(row),
                      },
                      ...(preview.trim() === ""
                        ? []
                        : [
                            {
                              label: DRAFTS_SENT_WORDS.COPY,
                              symbol: GLYPH.COPY,
                              tone: ROW_ACTION_TONE.NEUTRAL,
                              onPress: () => actions.copyText(preview),
                            },
                          ]),
                      {
                        label: DRAFTS_SENT_WORDS.OPEN_AGENT,
                        symbol: GLYPH.AGENT,
                        tone: ROW_ACTION_TONE.NEUTRAL,
                        onPress: () => actions.openAgent(row.agentId),
                      },
                    ],
                  ];

                  return (
                    <SentMessageRow
                      id={row.id}
                      place={agentPlaceName(agent, row.agentTitle)}
                      context={sentPlaceTitle(row)}
                      body={preview}
                      sentAt={row.sentAt}
                      agent={agentLookOf(agent)}
                      menu={menu}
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
