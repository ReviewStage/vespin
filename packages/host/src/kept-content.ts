import type { AgentGitHubImageView, AgentInboxAttachmentView } from "@repo/features/agent-view";
import { PAGE_OWNER, type PageOwner } from "@repo/features/page-wire";
import type {
  RepositoryFileAnswer,
  TasksPageAnswer,
  TasksPictureAnswer,
} from "@repo/features/tasks-view";
import type { PlayableVideoType } from "@repo/features/video-signature";
import { Data, Effect, Match, MutableHashMap, Option, Predicate } from "effect";

export const KEPT_CONTENT_CHARACTERS = 32 * 1024 * 1024;

const KEPT_SHARE = 4;

const KEPT_KIND = {
  AGENT_PICTURE: "agent-picture",
  INBOX_ATTACHMENT: "inbox-attachment",
  DESCRIPTION_PICTURE: "description-picture",
  PAGE_VERSION: "page-version",
  FILE_AT_COMMIT: "file-at-commit",
  GITHUB_IMAGE: "github-image",
  REPOSITORY_GITHUB_IMAGE: "repository-github-image",
} as const;

export class AgentPictureKey extends Data.TaggedClass(KEPT_KIND.AGENT_PICTURE)<{
  readonly agentId: string;
  readonly pictureId: string;
  readonly callId: string | undefined;
  readonly playable: PlayableVideoType;
}> {}

export class InboxAttachmentKey extends Data.TaggedClass(KEPT_KIND.INBOX_ATTACHMENT)<{
  readonly itemId: string;
  readonly attachmentId: string;
  readonly playable: PlayableVideoType;
}> {}

export class DescriptionPictureKey extends Data.TaggedClass(KEPT_KIND.DESCRIPTION_PICTURE)<{
  readonly taskId: string;
  readonly attachmentId: string;
}> {}

export class PageVersionKey extends Data.TaggedClass(KEPT_KIND.PAGE_VERSION)<{
  readonly ownerKind: PageOwner["kind"];
  readonly ownerId: string;
  readonly pageId: string;
  readonly version: number;
}> {}

export class FileAtCommitKey extends Data.TaggedClass(KEPT_KIND.FILE_AT_COMMIT)<{
  readonly taskId: string | undefined;
  readonly workspaceId: string | undefined;
  readonly repository: string | undefined;
  readonly path: string;
  readonly ref: string;
}> {}

export class GitHubImageKey extends Data.TaggedClass(KEPT_KIND.GITHUB_IMAGE)<{
  readonly agentId: string;
  readonly src: string;
}> {}

export class RepositoryGitHubImageKey extends Data.TaggedClass(KEPT_KIND.REPOSITORY_GITHUB_IMAGE)<{
  readonly workspaceId: string;
  readonly repository: string;
  readonly src: string;
}> {}

export type KeptKey =
  | AgentPictureKey
  | InboxAttachmentKey
  | DescriptionPictureKey
  | PageVersionKey
  | FileAtCommitKey
  | GitHubImageKey
  | RepositoryGitHubImageKey;

type Carrying<Answer> = Exclude<
  Answer,
  { readonly failure: unknown } | { readonly refusal: unknown }
>;

interface KeptAnswers {
  readonly [KEPT_KIND.AGENT_PICTURE]: Carrying<AgentInboxAttachmentView>;
  readonly [KEPT_KIND.INBOX_ATTACHMENT]: Carrying<AgentInboxAttachmentView>;
  readonly [KEPT_KIND.DESCRIPTION_PICTURE]: Carrying<TasksPictureAnswer>;
  readonly [KEPT_KIND.PAGE_VERSION]: Carrying<TasksPageAnswer>;
  readonly [KEPT_KIND.FILE_AT_COMMIT]: Carrying<RepositoryFileAnswer>;
  readonly [KEPT_KIND.GITHUB_IMAGE]: Carrying<AgentGitHubImageView>;
  readonly [KEPT_KIND.REPOSITORY_GITHUB_IMAGE]: Carrying<AgentGitHubImageView>;
}

export type KeptAnswer<Key extends KeptKey> = KeptAnswers[Key["_tag"]];

interface Entry {
  readonly answer: KeptAnswers[keyof KeptAnswers];
  readonly characters: number;
}

export interface KeptContent {
  readonly answer: <Key extends KeptKey, Answer>(
    key: Key,
    accountId: () => string | undefined,
    ask: Effect.Effect<Answer>,
    carries: (answer: Answer) => KeptAnswer<Key> | undefined,
  ) => Effect.Effect<Answer | KeptAnswer<Key>>;
  readonly forget: (which: (key: KeptKey) => boolean) => Effect.Effect<void>;
  readonly clear: Effect.Effect<void>;
}

function charactersOf<Value>(value: Value): number {
  if (Predicate.isString(value)) return value.length;

  if (!Predicate.isObjectOrArray(value)) return 0;
  let characters = 0;

  for (const each of Object.values(value)) characters += charactersOf(each);

  return characters;
}

export function keptOfAgent(agentId: string): (key: KeptKey) => boolean {
  return (key) =>
    Match.value(key).pipe(
      Match.tag(
        KEPT_KIND.AGENT_PICTURE,
        KEPT_KIND.GITHUB_IMAGE,
        (kept) => kept.agentId === agentId,
      ),
      Match.tag(
        KEPT_KIND.PAGE_VERSION,
        (kept) => kept.ownerKind === PAGE_OWNER.AGENT && kept.ownerId === agentId,
      ),
      Match.orElse(() => false),
    );
}

export function keptOfTask(taskId: string): (key: KeptKey) => boolean {
  return (key) =>
    Match.value(key).pipe(
      Match.tag(KEPT_KIND.DESCRIPTION_PICTURE, (kept) => kept.taskId === taskId),
      Match.tag(
        KEPT_KIND.PAGE_VERSION,
        (kept) => kept.ownerKind === PAGE_OWNER.TASK && kept.ownerId === taskId,
      ),
      Match.tag(KEPT_KIND.FILE_AT_COMMIT, (kept) => kept.taskId === taskId),
      Match.orElse(() => false),
    );
}

export function keptContent(budget: number): Effect.Effect<KeptContent> {
  return Effect.sync(() => {
    const kept = MutableHashMap.empty<KeptKey, Entry>();
    let account: string | undefined;
    let characters = 0;

    const remove = (key: KeptKey) => {
      const found = MutableHashMap.get(kept, key);

      if (Option.isNone(found)) return;
      MutableHashMap.remove(kept, key);
      characters -= found.value.characters;
    };

    const empty = () => {
      MutableHashMap.clear(kept);
      characters = 0;
      account = undefined;
    };

    const keptFor = (userId: string) => {
      if (account === userId) return;
      empty();
      account = userId;
    };

    const recall = (key: KeptKey, userId: string) => {
      keptFor(userId);
      const found = MutableHashMap.get(kept, key);

      if (Option.isNone(found)) return undefined;
      MutableHashMap.remove(kept, key);
      MutableHashMap.set(kept, key, found.value);

      return found.value.answer;
    };

    const keep = (key: KeptKey, userId: string, answer: Entry["answer"]) => {
      keptFor(userId);
      remove(key);
      const weight = charactersOf(answer);

      if (weight > budget / KEPT_SHARE) return;
      MutableHashMap.set(kept, key, { answer, characters: weight });
      characters += weight;
      const oldest: KeptKey[] = [];
      let over = characters - budget;

      for (const [each, entry] of kept) {
        if (over <= 0) break;
        oldest.push(each);
        over -= entry.characters;
      }

      for (const each of oldest) remove(each);
    };

    return {
      answer: (key, accountId, ask, carries) =>
        Effect.gen(function* () {
          const userId = accountId();

          if (userId === undefined) return yield* ask;
          const found = recall(key, userId);

          if (found !== undefined) {
            // SAFETY: `keep` is the one writer, and the one call keeping under a key is typed by its kind, so what is kept under it is that kind's answer.
            return found as KeptAnswer<typeof key>;
          }

          const answer = yield* ask;
          const content = carries(answer);

          if (content !== undefined && accountId() === userId) keep(key, userId, content);

          return answer;
        }),
      forget: (which) =>
        Effect.sync(() => {
          for (const key of Array.from(MutableHashMap.keys(kept)).filter(which)) remove(key);
        }),
      clear: Effect.sync(empty),
    };
  });
}
