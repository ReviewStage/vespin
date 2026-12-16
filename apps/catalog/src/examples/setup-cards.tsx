import { BUTTON_SIZE, BUTTON_VARIANT, Button, GAP, ProviderMark, SetupCard, Stack } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const NOTHING = (): void => undefined;

function SetupCards(): React.JSX.Element {
  return (
    <CatalogSection id="setup-card-states" title="Waiting, settled, and dismissed">
      <Stack gap={GAP.CONTROL}>
        <SetupCard
          label="Connect Gmail"
          leading={<ProviderMark provider="gmail" />}
          title="Connect Gmail"
          description="Read and label your mail."
          actions={
            <Button size={BUTTON_SIZE.COMPACT} variant={BUTTON_VARIANT.OUTLINE} onClick={NOTHING}>
              Connect
            </Button>
          }
          onSettings={NOTHING}
          onDismiss={NOTHING}
        />
        <SetupCard
          label="Gmail connected"
          leading={<ProviderMark provider="gmail" />}
          title="Gmail connected · ada@example.com"
          onSettings={NOTHING}
        />
        <SetupCard
          label="Not now: Linear"
          leading={<ProviderMark provider="linear" />}
          title="Not now: Linear"
          description="You dismissed this. Connect it anytime."
          muted
          actions={
            <Button size={BUTTON_SIZE.COMPACT} variant={BUTTON_VARIANT.QUIET} onClick={NOTHING}>
              Connect
            </Button>
          }
          onSettings={NOTHING}
        />
        <SetupCard
          label="Change Working style"
          leading={<GLYPH.MANAGER />}
          title="Change Working style"
          description="Check with me → Balanced"
          actions={
            <Button size={BUTTON_SIZE.COMPACT} variant={BUTTON_VARIANT.OUTLINE} onClick={NOTHING}>
              Change
            </Button>
          }
          onSettings={NOTHING}
          onDismiss={NOTHING}
        />
        <SetupCard
          label="Working style: Check with me"
          leading={<GLYPH.DONE />}
          title="Working style: Check with me"
          description="Was Balanced"
          actions={
            <Button size={BUTTON_SIZE.COMPACT} variant={BUTTON_VARIANT.OUTLINE} onClick={NOTHING}>
              Undo
            </Button>
          }
          onSettings={NOTHING}
        />
      </Stack>
    </CatalogSection>
  );
}

export const SETUP_CARDS_EXAMPLE: Example = {
  id: "setup-cards",
  title: "Setup cards",
  Render: SetupCards,
};
