import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { MANAGER_TEMPLATE_DRAFT, MANAGER_TEMPLATES } from "@repo/features/manager-templates";
import {
  ProviderMark,
  SUGGESTION_CARD_COLUMNS,
  SuggestionCard,
  SuggestionCardGrid,
  SuggestionCards,
  TEXT_TONE,
  Text,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { MANAGER_FACE_SIZE, ManagerFace } from "@repo/ui/manager-face";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const ALTERNATIVES = [
  { name: "Memory digest", detail: "Every Monday, posts the memories agents kept that week." },
  { name: "Weekly summary", detail: "Every Friday, sums up what the week's tasks shipped." },
  { name: "Morning triage", detail: "Each morning, sorts the issues opened overnight." },
] as const;

function AnsweredCardExample({
  onPress,
}: {
  onPress: (words: string) => void;
}): React.JSX.Element | null {
  const [at, setAt] = useState(1);
  const [accepted, setAccepted] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const shown = ALTERNATIVES[at - 1];

  if (dismissed || shown === undefined) return null;

  return (
    <SuggestionCard
      glyph={<GLYPH.MEMORY />}
      name={shown.name}
      detail={shown.detail}
      alternatives={accepted ? undefined : { at, total: ALTERNATIVES.length, onStep: setAt }}
      accept={{ label: "Add", onAccept: () => setAccepted(true) }}
      accepted={accepted ? { words: "Added", onUndo: () => setAccepted(false) } : undefined}
      onDismiss={() => setDismissed(true)}
      onPress={() => onPress(shown.name)}
    />
  );
}

function SuggestionCardsExample(): React.JSX.Element {
  const [pressed, setPressed] = useState("Nothing yet");

  return (
    <CatalogSection id="suggestion-cards" title="Suggested">
      <SuggestionCards title="Suggested">
        <AnsweredCardExample onPress={setPressed} />
        <SuggestionCard
          glyph={<GLYPH.MEMORY />}
          name="Memory digest"
          detail="Every Monday, posts the memories agents kept or corrected that week to your Inbox, and deletes the ones you mark."
          onPress={() => setPressed("Memory digest")}
        />
        <SuggestionCard
          glyph={<GLYPH.MEMORY />}
          name="Weekly summary"
          detail="Every Friday, sums up what the week's tasks shipped."
          onPress={() => setPressed("Weekly summary")}
        />
        <SuggestionCard
          glyph={<ProviderMark provider={INTEGRATION_PROVIDER.SENTRY} />}
          name="Investigate Sentry alerts"
          detail="When a Sentry alert fires, reads the issue and its stack trace, then opens a fix or posts what it found."
          needs={{
            mark: <ProviderMark provider={INTEGRATION_PROVIDER.SENTRY} />,
            words: "Connect Sentry",
          }}
          onPress={() => setPressed("Investigate Sentry alerts")}
        />
        <SuggestionCard
          glyph={<ProviderMark provider={INTEGRATION_PROVIDER.SENTRY} />}
          name="Investigate Sentry alerts"
          detail="A member who cannot connect Sentry is told whom to ask, and the card takes no press."
          needs={{
            mark: <ProviderMark provider={INTEGRATION_PROVIDER.SENTRY} />,
            words: "Ask an owner or admin to connect Sentry",
          }}
          disabled
          onPress={() => setPressed("The card asking for Sentry")}
        />
        <SuggestionCard
          glyph={<GLYPH.MEMORY />}
          name="Choose a workspace first"
          detail="A suggestion that cannot start yet stands faded and takes no press."
          disabled
          onPress={() => setPressed("The faded card")}
        />
      </SuggestionCards>
      <Text tone={TEXT_TONE.MUTED}>Pressed: {pressed}</Text>
      <SuggestionCardGrid columns={SUGGESTION_CARD_COLUMNS.THREE}>
        {MANAGER_TEMPLATES.map((template) => {
          const draft = MANAGER_TEMPLATE_DRAFT[template];

          return (
            <SuggestionCard
              key={template}
              glyph={<ManagerFace face={draft.face} size={MANAGER_FACE_SIZE.MESSAGE} />}
              name={draft.name}
              detail={draft.charter}
              onPress={() => setPressed(draft.name)}
            />
          );
        })}
      </SuggestionCardGrid>
    </CatalogSection>
  );
}

export const SUGGESTION_CARDS_EXAMPLE: Example = {
  id: "suggestion-cards",
  title: "Suggestion cards",
  Render: SuggestionCardsExample,
};
