import { PULL_REQUEST_PART } from "@repo/features/agent-view";
import { iosPullRequestFilesRoute } from "@repo/features/ios-app-links";
import type { Chapter } from "@repo/features/pull-request-chapters";
import {
  CHAPTER_RISK_WORDS,
  CHAPTERS_FAILURE_WORDS,
  CHAPTERS_SHOWN,
  CHAPTERS_WORDS,
  type ChapterRisk,
  type ChaptersShown,
  chaptersModelLabel,
  chaptersShown,
} from "@repo/features/pull-request-chapters-shown";
import { heldValue } from "@repo/host/held-read";
import {
  BAR_TITLE,
  EmptyState,
  FabricListSection,
  FabricRowForEach,
  FabricRowList,
  GLYPH,
  type Glyph,
  LIST_LOOK,
  LinkRow,
  type MarkLook,
  MarkRow,
  STATUS_TONE,
  type StatusTone,
  useColors,
  WORDS_EDGE,
  WordsRow,
} from "@repo/ui-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import type { ReactNode } from "react";
import { useOpenLink } from "../open-link.js";
import { type PullRequestKey, usePullRequestParts } from "../pull-requests/use-pull-request.js";
import { usePullRequestChapters } from "../pull-requests/use-pull-request-chapters.js";
import { useOnOwnTab } from "../tab-route.js";
import { LinkWorkspace } from "../tasks/link-standings.js";
import { useBarRoom } from "../use-bar-room.js";

const PULL_REQUEST_ONLY = [PULL_REQUEST_PART.PULL_REQUEST] as const;

const RISK_LOOK = {
  high: { symbol: GLYPH.FAILED, tone: STATUS_TONE.DANGER },
  medium: { symbol: GLYPH.FAILED, tone: STATUS_TONE.ATTENTION },
  low: { symbol: GLYPH.RESOLVED, tone: STATUS_TONE.COMPLETE },
} as const satisfies Record<ChapterRisk, { readonly symbol: Glyph; readonly tone: StatusTone }>;

function filesRowOf(at: number): string {
  return `files-${at}`;
}

function fileCount(chapter: Chapter): number {
  return new Set(chapter.hunkRefs.map((ref) => ref.path)).size;
}

function reasonsWords(reasons: readonly string[]): string {
  return reasons.map((reason) => `- ${reason}`).join("\n");
}

function reviewWords(chapter: Chapter): string {
  return chapter.keyChanges.map((change) => `- ${change.content}`).join("\n");
}

type ChapterRow =
  | { readonly id: string; readonly words: string }
  | {
      readonly id: string;
      readonly mark: MarkLook;
      readonly title: string;
      readonly pushes?: boolean;
    };

function chapterRows(chapter: Chapter, at: number): readonly ChapterRow[] {
  const { summary, risk, riskReasons, keyChanges } = chapter;

  return [
    { id: `summary-${at}`, words: summary },
    ...(risk === null
      ? []
      : [{ id: `risk-${at}`, mark: RISK_LOOK[risk], title: CHAPTER_RISK_WORDS[risk] }]),
    ...(riskReasons.length === 0
      ? []
      : [{ id: `reasons-${at}`, words: reasonsWords(riskReasons) }]),
    ...(keyChanges.length === 0
      ? []
      : [
          {
            id: `review-${at}`,
            words: `**${CHAPTERS_WORDS.WHAT_TO_REVIEW}**\n\n${reviewWords(chapter)}`,
          },
        ]),
    {
      id: filesRowOf(at),
      mark: { symbol: GLYPH.CHANGES, tone: STATUS_TONE.NEUTRAL },
      title: CHAPTERS_WORDS.files(fileCount(chapter)),
      pushes: true,
    },
  ];
}

function emptyOf(
  shown: ChaptersShown,
  retry: () => void,
  generate: () => void,
): ReactNode | undefined {
  switch (shown.kind) {
    case CHAPTERS_SHOWN.READING:
      return <EmptyState title={CHAPTERS_WORDS.READING} symbol={GLYPH.CHAPTERS} loading />;
    case CHAPTERS_SHOWN.GENERATING:
      return <EmptyState title={CHAPTERS_WORDS.GENERATING} symbol={GLYPH.CHAPTERS} loading />;
    case CHAPTERS_SHOWN.FAILED:
      return (
        <EmptyState title={CHAPTERS_WORDS.FAILED} symbol={GLYPH.FAILED} readFailed retry={retry} />
      );
    case CHAPTERS_SHOWN.NO_PULL_REQUEST:
      return <EmptyState title={CHAPTERS_WORDS.NO_PULL_REQUEST} symbol={GLYPH.CHAPTERS} />;
    case CHAPTERS_SHOWN.NONE:
      return (
        <EmptyState
          title={CHAPTERS_WORDS.NO_CHAPTERS}
          symbol={GLYPH.CHAPTERS}
          action={
            shown.generatable
              ? { label: CHAPTERS_WORDS.generate(shown.runsOn), onPress: generate }
              : undefined
          }
        />
      );
    case CHAPTERS_SHOWN.GENERATION_FAILED:
      return (
        <EmptyState
          title={CHAPTERS_FAILURE_WORDS[shown.failureKind]}
          symbol={GLYPH.FAILED}
          action={
            shown.generatable
              ? { label: CHAPTERS_WORDS.generate(undefined), onPress: generate }
              : undefined
          }
        />
      );
    case CHAPTERS_SHOWN.READY:
      return shown.chapters.length === 0 ? (
        <EmptyState title={CHAPTERS_WORDS.NOTHING} symbol={GLYPH.CHAPTERS} />
      ) : undefined;
  }
}

export function PullRequestChaptersScreen() {
  const {
    workspace = "",
    owner = "",
    name = "",
    number = "",
  } = useLocalSearchParams<{ workspace: string; owner: string; name: string; number: string }>();

  const key: PullRequestKey = {
    workspaceId: workspace,
    repository: `${owner}/${name}`,
    number: Number(number),
  };

  const colors = useColors();
  const bar = useBarRoom();
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const openLink = useOpenLink(key.workspaceId);
  const parts = usePullRequestParts(key, PULL_REQUEST_ONLY);
  const chapters = usePullRequestChapters(key);
  const head = heldValue(parts.pullRequest)?.pullRequest?.merging?.headSha;

  const shown = chaptersShown(chapters.answer, chapters.generating, {
    pullRequest: head,
    files: head,
  });

  const stale = shown.kind === CHAPTERS_SHOWN.READY && shown.stale && head !== undefined;
  const ready = shown.kind === CHAPTERS_SHOWN.READY ? shown : undefined;
  const filesRows = new Set((ready?.chapters ?? []).map((_, at) => filesRowOf(at)));

  return (
    <LinkWorkspace id={key.workspaceId}>
      <Stack.Screen
        options={{
          title: CHAPTERS_WORDS.CHAPTERS,
          headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
        }}
      />
      <FabricRowList
        look={LIST_LOOK.PLAIN}
        bar={bar}
        headersPin
        empty={emptyOf(shown, () => void chapters.retry(), chapters.generate)}
        onRefresh={chapters.retry}
        onSelect={(row) => {
          if (filesRows.has(row)) router.push(onOwnTab(iosPullRequestFilesRoute(key)));
        }}
      >
        {stale && ready !== undefined ? (
          <FabricListSection footer={ready.generatable ? undefined : CHAPTERS_WORDS.STALE}>
            {ready.generatable ? (
              <LinkRow
                symbol={GLYPH.RESTORE}
                label={CHAPTERS_WORDS.REGENERATE_CHAPTERS}
                detail={CHAPTERS_WORDS.STALE}
                onPress={chapters.generate}
              />
            ) : null}
          </FabricListSection>
        ) : null}
        {(ready?.chapters ?? []).map((chapter, at) => (
          <FabricListSection
            key={`${at}-${chapter.title}`}
            title={`${CHAPTERS_WORDS.place(at + 1)}${chapter.title}`}
            footer={
              at === (ready?.chapters.length ?? 0) - 1 && ready !== undefined
                ? CHAPTERS_WORDS.credit(chaptersModelLabel(ready.model))
                : undefined
            }
          >
            <FabricRowForEach data={chapterRows(chapter, at)} keyOf={(row) => row.id}>
              {(row) =>
                "words" in row ? (
                  <WordsRow
                    words={row.words}
                    repository={key.repository}
                    onOpenLink={openLink}
                    edge={WORDS_EDGE.ROWS}
                  />
                ) : (
                  <MarkRow id={row.id} mark={row.mark} title={row.title} pushes={row.pushes} />
                )
              }
            </FabricRowForEach>
          </FabricListSection>
        ))}
      </FabricRowList>
    </LinkWorkspace>
  );
}
