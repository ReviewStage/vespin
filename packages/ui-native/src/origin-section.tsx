import { VStack } from "@expo/ui/swift-ui";
import {
  listRowBackground,
  listRowInsets,
  listRowSeparator,
  onGeometryChange,
} from "@expo/ui/swift-ui/modifiers";
import type { FromMessage } from "@repo/features/agent-wire";
import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import {
  ORIGIN_ROOT,
  ORIGIN_WORDS,
  type OriginRoot,
  type OriginTrail,
  slackOriginOf,
} from "@repo/features/origin-trail-model";
import { sinceText } from "@repo/features/time-format";
import { SHOW_LESS_WORDS } from "@repo/features/words";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { SlackThreadMark } from "./channel-row.js";
import { ChipSymbol } from "./chip-mark.js";
import { PlaceLinkChip, SlackGuestChip } from "./entity-link-chip.js";
import { GLYPH } from "./glyph.js";
import { HostedRoom, HostedViews } from "./hosted-views.js";
import { useRowInset } from "./layout-margin.js";
import { MessageQuoteCard } from "./message-quote-card.js";
import { AgentFace, NativeAvatar } from "./message-row.js";
import { useMinute } from "./minute.js";
import { NativeText as Text } from "./native-text.js";
import { Press } from "./press.js";
import { ListSection } from "./row-list.js";
import { useColors } from "./tokens/colors.js";
import {
  GLYPH_GAP,
  LAYOUT_SIZE,
  MARK_SIZE,
  PRESS_SIZE,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { TEXT_SIZE } from "./tokens/type.js";

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: SPACE.S4,
    paddingVertical: SPACE.S2,
    gap: SPACE.S2,
  },
  unpaddedContainer: {
    gap: SPACE.S2,
  },
  collapsedRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.S2,
  },
  inlineWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: SPACE.S1,
    rowGap: SPACE.S1,
    flex: 1,
    minWidth: 0,
  },
  caption: {
    fontSize: TEXT_SIZE.FOOTNOTE,
  },
  quote: {
    borderStartWidth: MARK_SIZE.RULE,
    paddingStart: SPACE.S3,
    gap: SPACE_OFF_GRID.S1_5,
  },
  quoteText: {
    fontSize: TEXT_SIZE.SUBHEADLINE,
  },
  timeline: {
    gap: SPACE.S2,
  },
  step: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACE.S2,
  },
  dotWrap: {
    paddingTop: SPACE_OFF_GRID.S1_5,
  },
  dot: {
    width: MARK_SIZE.DOT,
    height: MARK_SIZE.DOT,
    borderRadius: MARK_SIZE.DOT,
  },
  stepBody: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: SPACE.S1,
    rowGap: SPACE.S1,
  },
  stepEnd: {
    fontSize: TEXT_SIZE.CAPTION,
    paddingTop: SPACE_OFF_GRID.S0_5,
  },
  facts: {
    gap: SPACE.S2,
  },
  fact: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.S3,
  },
  factLabel: {
    fontSize: TEXT_SIZE.FOOTNOTE,
    minWidth: SPACE.S12,
  },
  collapsePress: {
    flexDirection: "row",
    alignItems: "center",
    gap: GLYPH_GAP.COMPACT,
    alignSelf: "flex-start",
    paddingTop: SPACE_OFF_GRID.S0_5,
  },
  togglePress: {
    paddingVertical: LAYOUT_SIZE.INLINE_GLYPH_REACH,
    paddingEnd: LAYOUT_SIZE.INLINE_GLYPH_REACH,
    paddingStart: SPACE.S2,
    marginVertical: -LAYOUT_SIZE.INLINE_GLYPH_REACH,
    marginEnd: -LAYOUT_SIZE.INLINE_GLYPH_REACH,
    marginStart: -SPACE.S2,
  },
  sectionStrip: {
    minHeight: PRESS_SIZE,
    justifyContent: "center",
    paddingTop: SPACE.S1,
    paddingBottom: SPACE.S2,
  },
});

export type OriginMessageRead = Pick<
  ManagerChatLiveMessage,
  | "text"
  | "createdAt"
  | "authorKind"
  | "authorName"
  | "authorUserId"
  | "slackWritten"
  | "slackAuthorPicture"
  | "slackMessageUrl"
  | "slackThreadUrl"
>;

function writerOf(from: FromMessage, message: OriginMessageRead | undefined) {
  const name = message?.authorKind === MANAGER_CHAT_AUTHOR.PERSON ? message.authorName : undefined;
  const userId = from.requesterUserId ?? (name === undefined ? undefined : message?.authorUserId);

  return userId === undefined || userId === null ? undefined : { userId, name };
}

function MessageWriterChip({
  from,
  message,
  workspace,
  onOpenLink,
}: {
  readonly from: FromMessage;
  readonly message: OriginMessageRead | undefined;
  readonly workspace: string;
  readonly onOpenLink: (href: string) => void;
}) {
  if (from.slackAuthor !== undefined) {
    return <SlackGuestChip name={from.slackAuthor.name} picture={from.slackAuthor.picture} />;
  }

  const writer = writerOf(from, message);

  if (writer === undefined) return null;

  return (
    <PlaceLinkChip
      place={{ kind: LINK_DESTINATION.PERSON, userId: writer.userId }}
      workspace={workspace}
      fallback={writer.name}
      onOpenLink={onOpenLink}
    />
  );
}

function RootActorChip({
  root,
  message,
  workspace,
  onOpenLink,
}: {
  readonly root: OriginRoot;
  readonly message: OriginMessageRead | undefined;
  readonly workspace: string;
  readonly onOpenLink: (href: string) => void;
}) {
  switch (root.kind) {
    case ORIGIN_ROOT.MESSAGE:
      return (
        <MessageWriterChip
          from={root.from}
          message={message}
          workspace={workspace}
          onOpenLink={onOpenLink}
        />
      );
    case ORIGIN_ROOT.AUTOMATION:
      return (
        <PlaceLinkChip
          place={{ kind: LINK_DESTINATION.AUTOMATION, automationId: root.automationId }}
          workspace={workspace}
          fallback={root.name}
          onOpenLink={onOpenLink}
        />
      );
    case ORIGIN_ROOT.PERSON:
      return (
        <PlaceLinkChip
          place={{ kind: LINK_DESTINATION.PERSON, userId: root.userId }}
          workspace={workspace}
          fallback={root.name}
          onOpenLink={onOpenLink}
        />
      );
  }
}

function SlackMark({
  from,
  message,
  onOpenLink,
}: {
  readonly from: FromMessage;
  readonly message: OriginMessageRead | undefined;
  readonly onOpenLink: (href: string) => void;
}) {
  const { fromSlack, href } = slackOriginOf(from, message);

  if (!fromSlack) return null;

  return <SlackThreadMark onOpen={href === undefined ? undefined : () => onOpenLink(href)} />;
}

function TimelineStep({
  at,
  now,
  children,
}: {
  readonly at: number | undefined;
  readonly now: number;
  readonly children: React.ReactNode;
}) {
  const colors = useColors();

  return (
    <View style={styles.step}>
      <View style={styles.dotWrap}>
        <View style={[styles.dot, { backgroundColor: colors.CHIP_EDGE_STRONG }]} />
      </View>
      <View style={styles.stepBody}>{children}</View>
      {at === undefined ? null : (
        <Text style={[styles.stepEnd, { color: colors.TEXT_MUTED }]}>{sinceText(at, now)}</Text>
      )}
    </View>
  );
}

export function OriginTrailStrip({
  trail,
  workspace,
  endedAt,
  endedWords,
  message,
  onOpenLink,
  padded = true,
}: {
  readonly trail: OriginTrail;
  readonly workspace: string | undefined;
  readonly endedAt: number | undefined;
  readonly endedWords?: string | undefined;
  readonly message?: OriginMessageRead | undefined;
  readonly onOpenLink: (href: string) => void;
  readonly padded?: boolean | undefined;
}) {
  const colors = useColors();
  const now = useMinute();
  const [open, setOpen] = useState(false);

  if (workspace === undefined) return null;

  const { root } = trail;

  return (
    <View style={padded ? styles.container : styles.unpaddedContainer}>
      {!open ? (
        <View style={styles.collapsedRow}>
          <View style={styles.inlineWrap}>
            {root === undefined ? null : (
              <>
                <Text style={[styles.caption, { color: colors.TEXT_MUTED }]}>
                  {ORIGIN_WORDS.FROM}
                </Text>
                <RootActorChip
                  root={root}
                  message={message}
                  workspace={workspace}
                  onOpenLink={onOpenLink}
                />
              </>
            )}
            {trail.via === undefined ? null : (
              <>
                <Text style={[styles.caption, { color: colors.TEXT_MUTED }]}>
                  {ORIGIN_WORDS.VIA}
                </Text>
                <PlaceLinkChip
                  place={{ kind: LINK_DESTINATION.AGENT, agentId: trail.via }}
                  workspace={workspace}
                  onOpenLink={onOpenLink}
                />
              </>
            )}
            {root?.kind === ORIGIN_ROOT.MESSAGE ? (
              <SlackMark from={root.from} message={message} onOpenLink={onOpenLink} />
            ) : null}
          </View>
          <Press
            testID="origin-trail-toggle"
            accessibilityRole="button"
            accessibilityLabel={ORIGIN_WORDS.TITLE}
            accessibilityState={{ expanded: false }}
            onPress={() => setOpen(true)}
            style={styles.togglePress}
          >
            <ChipSymbol
              glyph={GLYPH.FOLDED}
              size={MARK_SIZE.INLINE_GLYPH}
              color={colors.TEXT_MUTED}
            />
          </Press>
        </View>
      ) : (
        <>
          {root?.kind === ORIGIN_ROOT.MESSAGE ? (
            <View style={[styles.quote, { borderColor: colors.CHIP_EDGE_STRONG }]}>
              {message !== undefined && message.text.trim() !== "" ? (
                <Text numberOfLines={4} style={[styles.quoteText, { color: colors.TEXT }]}>
                  {message.text.trim()}
                </Text>
              ) : null}
              <View style={styles.inlineWrap}>
                <PlaceLinkChip
                  place={{
                    kind: LINK_DESTINATION.MESSAGE,
                    agentId: root.from.agentId,
                    messageId: root.from.chatId,
                  }}
                  workspace={workspace}
                  onOpenLink={onOpenLink}
                />
                <SlackMark from={root.from} message={message} onOpenLink={onOpenLink} />
              </View>
            </View>
          ) : null}
          <View style={styles.timeline}>
            {root === undefined ? null : root.kind === ORIGIN_ROOT.MESSAGE ? (
              <TimelineStep at={message?.createdAt} now={now}>
                <MessageWriterChip
                  from={root.from}
                  message={message}
                  workspace={workspace}
                  onOpenLink={onOpenLink}
                />
                <Text style={[styles.caption, { color: colors.TEXT_MUTED }]}>
                  {ORIGIN_WORDS.WROTE_TO}
                </Text>
                <PlaceLinkChip
                  place={{ kind: LINK_DESTINATION.AGENT, agentId: root.from.agentId }}
                  workspace={workspace}
                  onOpenLink={onOpenLink}
                />
                <SlackMark from={root.from} message={message} onOpenLink={onOpenLink} />
              </TimelineStep>
            ) : (
              <TimelineStep at={root.at} now={now}>
                <RootActorChip
                  root={root}
                  message={message}
                  workspace={workspace}
                  onOpenLink={onOpenLink}
                />
                <Text style={[styles.caption, { color: colors.TEXT_MUTED }]}>
                  {ORIGIN_WORDS.STARTED}
                </Text>
                <PlaceLinkChip
                  place={{ kind: LINK_DESTINATION.AGENT, agentId: root.started }}
                  workspace={workspace}
                  onOpenLink={onOpenLink}
                />
              </TimelineStep>
            )}
            {trail.starts.map((start) => (
              <TimelineStep key={start.agentId} at={start.at} now={now}>
                <PlaceLinkChip
                  place={{ kind: LINK_DESTINATION.AGENT, agentId: start.by }}
                  workspace={workspace}
                  onOpenLink={onOpenLink}
                />
                <Text style={[styles.caption, { color: colors.TEXT_MUTED }]}>
                  {ORIGIN_WORDS.STARTED}
                </Text>
                <PlaceLinkChip
                  place={{ kind: LINK_DESTINATION.AGENT, agentId: start.agentId }}
                  workspace={workspace}
                  onOpenLink={onOpenLink}
                />
                {start.taskId === undefined ? null : (
                  <>
                    <Text style={[styles.caption, { color: colors.TEXT_MUTED }]}>
                      {ORIGIN_WORDS.IN}
                    </Text>
                    <PlaceLinkChip
                      place={{ kind: LINK_DESTINATION.TASK, taskId: start.taskId }}
                      workspace={workspace}
                      onOpenLink={onOpenLink}
                    />
                  </>
                )}
              </TimelineStep>
            ))}
            {endedWords === undefined ? null : (
              <TimelineStep at={endedAt} now={now}>
                <PlaceLinkChip
                  place={{ kind: LINK_DESTINATION.AGENT, agentId: trail.opener }}
                  workspace={workspace}
                  onOpenLink={onOpenLink}
                />
                <Text style={[styles.caption, { color: colors.TEXT_MUTED }]}>{endedWords}</Text>
                {trail.openerTaskId === undefined ? null : (
                  <>
                    <Text style={[styles.caption, { color: colors.TEXT_MUTED }]}>
                      {ORIGIN_WORDS.IN}
                    </Text>
                    <PlaceLinkChip
                      place={{ kind: LINK_DESTINATION.TASK, taskId: trail.openerTaskId }}
                      workspace={workspace}
                      onOpenLink={onOpenLink}
                    />
                  </>
                )}
              </TimelineStep>
            )}
          </View>
          <Press
            testID="origin-trail-toggle"
            accessibilityRole="button"
            accessibilityLabel={SHOW_LESS_WORDS}
            accessibilityState={{ expanded: true }}
            onPress={() => setOpen(false)}
            style={styles.collapsePress}
          >
            <ChipSymbol
              glyph={GLYPH.UNFOLDED}
              size={MARK_SIZE.SMALL_GLYPH}
              color={colors.TEXT_MUTED}
            />
            <Text style={[styles.caption, { color: colors.TEXT_MUTED }]}>{SHOW_LESS_WORDS}</Text>
          </Press>
        </>
      )}
    </View>
  );
}

export function OriginSection({
  trail,
  workspace,
  endedAt,
  endedWords,
  message,
  onOpenLink,
}: {
  readonly trail: OriginTrail;
  readonly workspace: string | undefined;
  readonly endedAt: number | undefined;
  readonly endedWords: string;
  readonly message?: OriginMessageRead | undefined;
  readonly onOpenLink: (href: string) => void;
}) {
  const inset = useRowInset();
  const [room, setRoom] = useState<number | undefined>(undefined);

  if (workspace === undefined) return null;

  return (
    <ListSection title={ORIGIN_WORDS.TITLE}>
      <VStack
        alignment="leading"
        modifiers={[
          listRowBackground("clear"),
          listRowSeparator("hidden"),
          listRowInsets({ leading: inset.lead, trailing: 0, top: 0, bottom: 0 }),
        ]}
      >
        <VStack alignment="leading" modifiers={[onGeometryChange(({ width }) => setRoom(width))]}>
          <HostedRoom width={room}>
            <HostedViews matchContents={{ vertical: true }}>
              <View style={[styles.sectionStrip, { paddingEnd: inset.margin }]}>
                <OriginTrailStrip
                  trail={trail}
                  workspace={workspace}
                  endedAt={endedAt}
                  endedWords={endedWords}
                  message={message}
                  onOpenLink={onOpenLink}
                  padded={false}
                />
              </View>
            </HostedViews>
          </HostedRoom>
        </VStack>
      </VStack>
    </ListSection>
  );
}

function OriginFact({
  label,
  children,
}: {
  readonly label: string;
  readonly children: React.ReactNode;
}) {
  const colors = useColors();

  return (
    <View style={styles.fact}>
      <Text style={[styles.factLabel, { color: colors.TEXT_MUTED }]}>{label}</Text>
      <View style={styles.inlineWrap}>{children}</View>
    </View>
  );
}

function OriginMessageQuote({
  from,
  message,
  workspace,
  picture,
  onOpenLink,
}: {
  readonly from: FromMessage;
  readonly message: OriginMessageRead;
  readonly workspace: string;
  readonly picture: ((userId: string | undefined) => string | undefined) | undefined;
  readonly onOpenLink: (href: string) => void;
}) {
  const { slackAuthor } = from;
  const name = slackAuthor?.name ?? message.authorName;
  const userId = slackAuthor === undefined ? (message.authorUserId ?? undefined) : undefined;

  const face =
    message.authorKind === MANAGER_CHAT_AUTHOR.PERSON || slackAuthor !== undefined ? (
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <NativeAvatar
          name={name}
          picture={slackAuthor?.picture ?? message.slackAuthorPicture ?? picture?.(userId)}
          id={userId ?? name}
          size={MARK_SIZE.AVATAR}
        />
      </View>
    ) : (
      <AgentFace size={MARK_SIZE.AVATAR} />
    );

  const place = {
    kind: LINK_DESTINATION.MESSAGE,
    agentId: from.agentId,
    messageId: from.chatId,
  } as const;

  return (
    <MessageQuoteCard
      face={face}
      name={name}
      at={message.createdAt}
      sourceWords={
        from.threadRoot === undefined ? ORIGIN_WORDS.CHAT_WITH : ORIGIN_WORDS.THREAD_WITH
      }
      source={
        <>
          <PlaceLinkChip
            place={{ kind: LINK_DESTINATION.AGENT, agentId: from.agentId }}
            workspace={workspace}
            onOpenLink={onOpenLink}
          />
          <SlackMark from={from} message={message} onOpenLink={onOpenLink} />
        </>
      }
      words={message.text.trim()}
      openHint={ORIGIN_WORDS.OPEN_MESSAGE}
      onOpen={() => onOpenLink(linkOf(place, workspace))}
    />
  );
}

function OriginFrom({
  root,
  message,
  workspace,
  onOpenLink,
}: {
  readonly root: OriginRoot;
  readonly message: OriginMessageRead | undefined;
  readonly workspace: string;
  readonly onOpenLink: (href: string) => void;
}) {
  if (root.kind !== ORIGIN_ROOT.MESSAGE)
    return (
      <RootActorChip root={root} message={message} workspace={workspace} onOpenLink={onOpenLink} />
    );

  return (
    <>
      <PlaceLinkChip
        place={{
          kind: LINK_DESTINATION.MESSAGE,
          agentId: root.from.agentId,
          messageId: root.from.chatId,
        }}
        workspace={workspace}
        onOpenLink={onOpenLink}
      />
      <SlackMark from={root.from} message={message} onOpenLink={onOpenLink} />
    </>
  );
}

export function TaskOriginSection({
  trail,
  workspace,
  requester,
  createdAt,
  message,
  picture,
  onOpenLink,
}: {
  readonly trail: OriginTrail | undefined;
  readonly workspace: string | undefined;
  readonly requester: string | undefined;
  readonly createdAt: number;
  readonly message?: OriginMessageRead | undefined;
  readonly picture?: ((userId: string | undefined) => string | undefined) | undefined;
  readonly onOpenLink: (href: string) => void;
}) {
  const inset = useRowInset();
  const colors = useColors();
  const now = useMinute();
  const root = trail?.root;
  const ago = sinceText(createdAt, now);

  const quoted =
    root?.kind === ORIGIN_ROOT.MESSAGE &&
    workspace !== undefined &&
    message !== undefined &&
    message.text.trim() !== ""
      ? root.from
      : undefined;

  return (
    <ListSection>
      <VStack
        alignment="leading"
        modifiers={[
          listRowBackground("clear"),
          listRowSeparator("hidden"),
          listRowInsets({
            leading: inset.lead,
            trailing: inset.margin,
            top: SPACE.S1,
            bottom: SPACE.S2,
          }),
        ]}
      >
        <HostedViews matchContents={{ vertical: true }}>
          <View style={styles.unpaddedContainer}>
            <View style={styles.facts}>
              <OriginFact label={ORIGIN_WORDS.CREATED}>
                {trail === undefined || workspace === undefined ? (
                  requester === undefined ? null : (
                    <Text style={[styles.caption, { color: colors.TEXT }]}>{requester}</Text>
                  )
                ) : (
                  <PlaceLinkChip
                    place={{ kind: LINK_DESTINATION.AGENT, agentId: trail.opener }}
                    workspace={workspace}
                    onOpenLink={onOpenLink}
                  />
                )}
                <Text style={[styles.caption, { color: colors.TEXT_MUTED }]}>{`· ${ago}`}</Text>
              </OriginFact>
              {root === undefined || workspace === undefined || quoted !== undefined ? null : (
                <OriginFact label={ORIGIN_WORDS.FROM_LABEL}>
                  <OriginFrom
                    root={root}
                    message={message}
                    workspace={workspace}
                    onOpenLink={onOpenLink}
                  />
                </OriginFact>
              )}
            </View>
            {quoted === undefined || message === undefined || workspace === undefined ? null : (
              <OriginMessageQuote
                from={quoted}
                message={message}
                workspace={workspace}
                picture={picture}
                onOpenLink={onOpenLink}
              />
            )}
          </View>
        </HostedViews>
      </VStack>
    </ListSection>
  );
}
