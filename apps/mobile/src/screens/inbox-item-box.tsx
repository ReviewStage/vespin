import { PRODUCT_PICTURE_KIND } from "@repo/features/analytics";
import { holderRepository, holderTask, holderWorkspaceId } from "@repo/features/inbox-list-model";
import { LINK_DESTINATION, linkOf, linkWorkspaceStep } from "@repo/features/link-grammar";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import { type OptionMediaDoors, UndeliveredReply } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { type InboxThreadHeld, useReadOnOpen, useThreadMedia } from "../inbox/use-inbox.js";
import { useThreadAnswer, useUndeliveredShown } from "../inbox/use-thread-answer.js";
import { openInSafari, useOpenLink } from "../open-link.js";
import { PicturesProvider } from "../use-pictures.js";
import { ThreadComposer as AskComposer, openAskMedia, undeliveredLineOf } from "./inbox-ask.js";

export function useItemAskDoors(listed: InboxThreadHeld): OptionMediaDoors {
  const { holder, item } = listed;
  const workspaceId = holderWorkspaceId(holder);
  const openLink = useOpenLink(workspaceId);
  const workspaces = useQuery({ ...appStateQuery, select: selectWorkspaces }).data ?? [];
  const workspaceStep = linkWorkspaceStep(workspaceId, workspaces);
  const media = useMemo(() => openAskMedia(item), [item]);
  const { sourceOf, retry } = useThreadMedia(item.id, media);
  const task = holderTask(holder);

  return {
    source: sourceOf,
    retry,
    openPage: (page) =>
      openLink(
        linkOf(
          { kind: LINK_DESTINATION.PAGE, taskId: page.place.taskId, pageId: page.pageId },
          workspaceStep,
        ),
      ),
    openLink,
    openVideoElsewhere: () =>
      openInSafari(
        linkOf(
          { kind: LINK_DESTINATION.INBOX_ITEM, taskId: task?.id, itemId: item.id },
          workspaceStep,
        ),
      ),
    repository: holderRepository(holder),
  };
}

export function InboxItemBox({
  listed,
  readerId,
  agentName,
  askInThread = false,
  inCard = false,
}: {
  readonly listed: InboxThreadHeld;
  readonly readerId: string | undefined;
  readonly agentName: string;
  readonly askInThread?: boolean | undefined;
  readonly inCard?: boolean | undefined;
}) {
  const { holder, item } = listed;
  const glanced = inCard ? { ...listed, glance: true as const } : listed;
  const answer = useThreadAnswer(glanced, readerId);
  const undelivered = useUndeliveredShown(item);
  const workspaceId = holderWorkspaceId(holder);
  const task = holderTask(holder);
  const doors = useItemAskDoors(listed);

  useReadOnOpen(inCard ? undefined : listed);

  return (
    <PicturesProvider
      owner={PICTURE_OWNER.INBOX}
      ownerId={item.id}
      kind={PRODUCT_PICTURE_KIND.INBOX}
    >
      <AskComposer
        item={item}
        answer={answer}
        agentName={agentName}
        place={{ workspaceId, taskId: task?.id, repository: holderRepository(holder) }}
        doors={doors}
        askInThread={askInThread}
        inCard={inCard}
        replies={
          undelivered.lines.length === 0
            ? undefined
            : undelivered.lines.map((line) => (
                <UndeliveredReply
                  key={line.key}
                  words={line.text}
                  line={undeliveredLineOf(line, answer)}
                />
              ))
        }
      />
    </PicturesProvider>
  );
}
