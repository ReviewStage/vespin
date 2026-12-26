import { TIME_LOOK } from "@repo/features/time-look";
import {
  AVATAR_SIZE,
  Avatar,
  GAP,
  MessageQuoteCard,
  MessageQuoteCardSkeleton,
  Stack,
  Text,
} from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";
import { Time } from "./time";

const SENT_AT = Date.UTC(2026, 11, 11, 17, 0);

const SHORT = "Can you make me an admin in the personal workspace?";

const LONG =
  "I tried to make the switch myself, but neither I nor the agents can reach Vercel right now. The connection doesn't come through to us. So this one is quicker for you, about 3 minutes, and it's a one-time switch. Open Vercel and go to the code-website project. Click Settings, then Environments, then Production. Turn on Auto-assign Custom Production Domains and click Save. From now on, every website merge goes live on its own. Go to Deployments, find the newest Production deployment, and promote it.";

function MessageQuotes(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="message-quote" title="A linked message, quoted">
        <div className="catalog-column">
          <Stack gap={GAP.BLOCK}>
            <MessageQuoteCard
              face={<Avatar name="Max Beato" size={AVATAR_SIZE.CARD} />}
              name="Max Beato"
              time={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
              source="Chat with Website Manager"
              words={SHORT}
              onOpen={() => undefined}
            >
              <Text>{SHORT}</Text>
            </MessageQuoteCard>
            <MessageQuoteCard
              face={<Avatar name="Website Manager" size={AVATAR_SIZE.CARD} />}
              name="Website Manager"
              time={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
              source="Thread: Switch production domains"
              words={LONG}
              onOpen={() => undefined}
            >
              <Text>{LONG}</Text>
            </MessageQuoteCard>
          </Stack>
        </div>
      </CatalogSection>
      <CatalogSection id="message-quote-loading" title="Loading">
        <div className="catalog-column">
          <MessageQuoteCardSkeleton />
        </div>
      </CatalogSection>
    </>
  );
}

export const MESSAGE_QUOTES_EXAMPLE: Example = {
  id: "message-quotes",
  title: "Message quotes",
  Render: MessageQuotes,
};
