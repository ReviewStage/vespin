import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import {
  BUTTON_VARIANT,
  Button,
  Shortcut,
  SidebarCard,
  type SidebarCardClip,
  TEXT_TONE,
  Text,
} from "@repo/ui";
import { Predicate } from "effect";
import { type ReactNode, useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";
import { useStandIn } from "./video-player";

const POSTER = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400"><rect width="640" height="400" fill="#f5f5f7"/><rect x="40" y="60" width="560" height="36" fill="#e3e3e8"/><rect x="40" y="110" width="560" height="36" fill="#e3e3e8"/><rect x="40" y="220" width="110" height="34" fill="#3d5ac8"/></svg>',
)}`;

function useClip(): SidebarCardClip | undefined {
  const standIn = useStandIn();

  return Predicate.isString(standIn) ? undefined : { src: standIn.url, poster: POSTER };
}

function Sample({
  label,
  title,
  line,
  clip,
  actionLabel,
}: {
  label: string;
  title: ReactNode;
  line: string;
  clip: SidebarCardClip | undefined;
  actionLabel?: string | undefined;
}): React.JSX.Element {
  const [shown, setShown] = useState(true);
  const [tries, setTries] = useState(0);

  return (
    <div className="catalog-intro-room">
      <SidebarCard
        shown={shown}
        label={label}
        title={title}
        line={tries === 0 ? line : `${line} (tried ${tries}×)`}
        clip={clip}
        action={
          actionLabel === undefined
            ? undefined
            : { label: actionLabel, onPress: () => setTries((count) => count + 1) }
        }
        onDismiss={() => setShown(false)}
      />
      {shown ? null : (
        <div>
          <Button variant={BUTTON_VARIANT.QUIET} onClick={() => setShown(true)}>
            Show again
          </Button>
        </div>
      )}
    </div>
  );
}

function Cards(): React.JSX.Element {
  const clip = useClip();

  return (
    <>
      <Sample
        label="Tip"
        title={
          <>
            Press <Shortcut chord={APP_SHORTCUTS[APP_COMMAND.COMMAND_PALETTE].chord} /> to jump
          </>
        }
        line="Open any task, agent, or setting from one box."
        clip={clip}
        actionLabel="Try it"
      />
      <Sample
        label="Tip"
        title="Mention an agent to steer it"
        line="Comment on a task's description and name the agent."
        clip={clip}
      />
      <Sample
        label="What's new"
        title="Tasks you set aside wait in Backlog until you come back"
        line="Set a task aside and pick it up later."
        clip={undefined}
      />
    </>
  );
}

function SidebarCards(): React.JSX.Element {
  return (
    <CatalogSection id="sidebar-card-foot" title="A sidebar's foot">
      <div className="catalog-narrow">
        <Cards />
        <Text tone={TEXT_TONE.MUTED}>The account row starts here.</Text>
      </div>
    </CatalogSection>
  );
}

export const SIDEBAR_CARDS_EXAMPLE: Example = {
  id: "sidebar-cards",
  title: "Sidebar cards",
  Render: SidebarCards,
};
