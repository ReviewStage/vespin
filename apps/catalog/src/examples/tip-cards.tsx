import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import { BUTTON_VARIANT, Button, Shortcut, TEXT_TONE, Text, TipCard, type TipClip } from "@repo/ui";
import { Predicate } from "effect";
import { type ReactNode, useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";
import { useStandIn } from "./video-player";

const POSTER = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400"><rect width="640" height="400" fill="#f5f5f7"/><rect x="40" y="60" width="560" height="36" fill="#e3e3e8"/><rect x="40" y="110" width="560" height="36" fill="#e3e3e8"/><rect x="40" y="220" width="110" height="34" fill="#3d5ac8"/></svg>',
)}`;

function useClip(): TipClip | undefined {
  const standIn = useStandIn();

  return Predicate.isString(standIn) ? undefined : { src: standIn.url, poster: POSTER };
}

function Sample({
  title,
  line,
  clip,
  actionLabel,
}: {
  title: ReactNode;
  line: string;
  clip: TipClip | undefined;
  actionLabel?: string | undefined;
}): React.JSX.Element {
  const [shown, setShown] = useState(true);
  const [tries, setTries] = useState(0);

  return (
    <div className="catalog-intro-room">
      <TipCard
        shown={shown}
        title={title}
        line={tries === 0 ? line : `${line} (tried ${tries}×)`}
        clip={clip}
        action={
          actionLabel === undefined
            ? undefined
            : { label: actionLabel, onPress: () => setTries((count) => count + 1) }
        }
        menu={[
          { label: "Next tip", onSelect: () => setTries(0) },
          { label: "Don't show tips", onSelect: () => setShown(false) },
        ]}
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
        title="Mention an agent to steer it"
        line="Comment on a task's description and name the agent."
        clip={clip}
      />
      <Sample
        title="Tasks wait in Backlog"
        line="Set a task aside and pick it up later."
        clip={undefined}
      />
    </>
  );
}

function TipCards(): React.JSX.Element {
  return (
    <CatalogSection id="tip-card-sidebar" title="A sidebar's foot">
      <div className="catalog-narrow">
        <Cards />
        <Text tone={TEXT_TONE.MUTED}>The account row starts here.</Text>
      </div>
    </CatalogSection>
  );
}

export const TIP_CARDS_EXAMPLE: Example = {
  id: "tip-cards",
  title: "Tip cards",
  Render: TipCards,
};
