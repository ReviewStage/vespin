// inbox-item-box.tsx -- the Inbox's own box over one thread read whole, as it stands away from the thread's page: its open ask's controls inside it, the reader's replies that did not go over them, and the ask's option files, its pictures and recordings drawn from the service's address, docked over a Manager chat thread or at an Inbox feed card's foot.

import { PRODUCT_PICTURE_KIND } from "@repo/features/analytics";
import { holderRepository, holderTask, holderWorkspaceId } from "@repo/features/inbox-list-model";
import { LINK_DESTINATION, linkOf, linkWorkspaceStep } from "@repo/features/link-grammar";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import { UndeliveredReply } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { type InboxThreadHeld, useReadOnOpen, useThreadMedia } from "../inbox/use-inbox.js";
import { useThreadAnswer, useUndeliveredShown } from "../inbox/use-thread-answer.js";
import { openInSafari, useOpenLink } from "../open-link.js";
import { PicturesProvider } from "../use-pictures.js";
import {
  ThreadComposer as AskComposer,
  type OptionMediaDoors,
  openAskMedia,
  undeliveredLineOf,
} from "./inbox-ask.js";

/**
 * The Inbox's own box over the thread `listed` holds, as a Manager chat
 * thread's box holds its ask (`ChatAskBox`) and a feed card's foot holds its
 * thread's box: its open ask's controls over the field, so Send answers
 * through the Inbox with the note beside it; the reader's replies that did
 * not go over the ask with Retry, Edit, and Delete, since neither place
 * draws the thread's own foot; and its draft and sends the thread's one hold
 * (`useThreadAnswer`), so a reply here and one on the thread's page go as
 * one box's. Docked, it marks the thread read as it stands, as opening it in
 * the Inbox does; at a card's foot (`inCard`) it was only glanced at, so it
 * marks nothing read and nods to nothing.
 */
export function InboxItemBox({
  listed,
  readerId,
  agentName,
  inCard = false,
  alsoSends = false,
}: {
  readonly listed: InboxThreadHeld;
  readonly readerId: string | undefined;
  readonly agentName: string;
  /** Whether it stands over a Manager's chat thread, whose plain replies may go to the chat's top too (`ThreadComposer`'s `alsoSends`). */
  readonly alsoSends?: boolean | undefined;
  /** Whether it stands at an Inbox feed card's foot rather than docked over a screen. */
  readonly inCard?: boolean | undefined;
}) {
  const { holder, item } = listed;
  const glanced = inCard ? { ...listed, glance: true as const } : listed;
  const answer = useThreadAnswer(glanced, readerId);
  const undelivered = useUndeliveredShown(item);
  const workspaceId = holderWorkspaceId(holder);
  const openLink = useOpenLink(workspaceId);
  const workspaces = useQuery({ ...appStateQuery, select: selectWorkspaces }).data ?? [];
  const workspaceStep = linkWorkspaceStep(workspaceId, workspaces);

  useReadOnOpen(inCard ? undefined : listed);

  // Note that only the ask's option files are read here, since what holds the box draws the thread's own messages.
  const media = useMemo(() => openAskMedia(item), [item]);

  const { sourceOf, retry } = useThreadMedia(item.id, media);
  const task = holderTask(holder);

  const doors: OptionMediaDoors = {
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

  // Note that the ask's option pictures and recordings read their own sources under the thread, as its page's do.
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
        inCard={inCard}
        alsoSends={alsoSends}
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
