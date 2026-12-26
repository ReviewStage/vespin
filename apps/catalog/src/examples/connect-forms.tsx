import {
  ConnectForm,
  OutsideLink,
  Snippet,
  SnippetAddon,
  SnippetCopyButton,
  SnippetInput,
  SnippetText,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { inputProblem } from "@repo/ui/reported-failure";
import { useRef, useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const copyToClipboard = (text: string): Promise<void> => navigator.clipboard.writeText(text);

function CommandExample({ checking = false }: { checking?: boolean }): React.JSX.Element {
  const field = useRef<HTMLInputElement | null>(null);
  const [value, setValue] = useState(checking ? "example-token-0000000000" : "");

  return (
    <ConnectForm
      fieldRef={field}
      label="Token"
      busy={checking}
      busyWords="Checking"
      value={value}
      onChange={setValue}
      onSave={() => undefined}
    >
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        Run in a terminal, then paste the token
      </Text>
      <Snippet code="claude setup-token">
        <SnippetAddon>
          <SnippetText>$</SnippetText>
        </SnippetAddon>
        <SnippetInput label="Setup-token command" />
        <SnippetAddon>
          <SnippetCopyButton what="command" copy={copyToClipboard} />
        </SnippetAddon>
      </Snippet>
    </ConnectForm>
  );
}

function KeyExample({ saved = false }: { saved?: boolean }): React.JSX.Element {
  const field = useRef<HTMLInputElement | null>(null);
  const [value, setValue] = useState("");
  const [refused, setRefused] = useState(!saved);

  return (
    <ConnectForm
      fieldRef={field}
      label="Key"
      busyWords="Checking"
      saved={saved}
      error={refused ? inputProblem("That isn't a key. Check it and try again.") : undefined}
      value={value}
      onChange={(next) => {
        setValue(next);
        setRefused(false);
      }}
      onSave={(pasted) => setRefused(!pasted.startsWith("sk-"))}
    >
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        Create a key in the{" "}
        <OutsideLink href="https://example.com/keys" open={() => undefined}>
          Example Console
        </OutsideLink>
      </Text>
    </ConnectForm>
  );
}

function ConnectForms(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="connect-form-command" title="A command, and the token it prints">
        <CommandExample />
      </CatalogSection>
      <CatalogSection id="connect-form-checking" title="Checking the token">
        <CommandExample checking />
      </CatalogSection>
      <CatalogSection id="connect-form-refused" title="A refused key">
        <KeyExample />
      </CatalogSection>
      <CatalogSection id="connect-form-saved" title="Replacing a saved key">
        <KeyExample saved />
      </CatalogSection>
    </>
  );
}

export const CONNECT_FORMS_EXAMPLE: Example = {
  id: "connect-forms",
  title: "Connect forms",
  Render: ConnectForms,
};
