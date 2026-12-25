import { selectInboxReader } from "@repo/host/app-state-reads";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { launchShareTo } from "../host/launch-arguments.js";
import { useMemberPictures } from "../member-pictures.js";
import { StackShareBar } from "../share/share-bar.js";
import { SharePage } from "../share/share-page.js";
import {
  FIXTURE_DESTINATIONS,
  FIXTURE_SHARED_PICTURES,
  FIXTURE_SHARED_WORDS,
} from "../share/share-page-fixture.js";
import { useShareReact } from "../share/use-share-react.js";
import { useShareThread } from "../share/use-share-thread.js";
import { useShareChats, useShareDestinations } from "../share-sheet.js";
import { useBarRoom } from "../use-bar-room.js";
import { usePillField } from "../use-pill-field.js";

const LAUNCHED_TO = launchShareTo();

const LAUNCHED_PICKS = LAUNCHED_TO === undefined ? undefined : [LAUNCHED_TO];

export function SharePageScreen() {
  const barRoom = useBarRoom();
  const react = useShareReact();
  const thread = useShareThread();
  const pictureOf = useMemberPictures();
  const destinations = useShareDestinations() ?? FIXTURE_DESTINATIONS;
  const chats = useShareChats(destinations);
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const [words, setWords] = useState(FIXTURE_SHARED_WORDS);
  const [attached, setAttached] = useState(FIXTURE_SHARED_PICTURES);

  const field = usePillField(words, setWords, {
    attached,
    detach: (id) => setAttached((now) => now.filter((each) => each.id !== id)),
  });

  return (
    <SharePage
      Bar={StackShareBar}
      barRoom={barRoom}
      destinations={destinations}
      chats={chats}
      {...thread}
      readerId={readerId}
      pictureOf={pictureOf}
      words={words}
      onWords={setWords}
      pills={field.pills}
      opening={false}
      initialPicks={LAUNCHED_PICKS}
      holdsPictures={attached.length > 0}
      onSend={() => false}
      onReact={react}
      onCancel={() => undefined}
    />
  );
}
