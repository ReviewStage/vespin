import {
  ALIGN,
  CHECKBOX_SIZE,
  Checkbox,
  CodeBlock,
  CodeBlockActions,
  CodeBlockCode,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
  GAP,
  Stack,
} from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const copyToClipboard = (text: string): Promise<void> => navigator.clipboard.writeText(text);

const STORE_PROFILE = "xcrun notarytool store-credentials vespin \\\n  --team-id ABCD1234";

function WithDetail(): React.JSX.Element {
  const [checked, setChecked] = useState(false);

  return (
    <Checkbox
      checked={checked}
      onChange={setChecked}
      detail={
        <CodeBlock>
          <CodeBlockHeader>
            <CodeBlockTitle mono>sh</CodeBlockTitle>
            <CodeBlockActions>
              <CodeBlockCopyButton value={STORE_PROFILE} copy={copyToClipboard} />
            </CodeBlockActions>
          </CodeBlockHeader>
          <CodeBlockCode code={STORE_PROFILE} />
        </CodeBlock>
      }
    >
      On your Mac, store the notarization profile:
    </Checkbox>
  );
}

function WithWordsBeside(): React.JSX.Element {
  const [checked, setChecked] = useState(false);

  return (
    <Checkbox
      label="On your Mac, store the notarization profile"
      checked={checked}
      onChange={setChecked}
      beside={
        <>
          On your Mac, store the notarization profile:
          <CodeBlock>
            <CodeBlockHeader>
              <CodeBlockTitle mono>Shell</CodeBlockTitle>
              <CodeBlockActions>
                <CodeBlockCopyButton value="xcrun notarytool history" copy={copyToClipboard} />
              </CodeBlockActions>
            </CodeBlockHeader>
            <CodeBlockCode code="xcrun notarytool history" />
          </CodeBlock>
          It lists the uploads it can read.
        </>
      }
    />
  );
}

function Held({ start, children }: { start: boolean; children: string }): React.JSX.Element {
  const [checked, setChecked] = useState(start);

  return (
    <Checkbox checked={checked} onChange={setChecked}>
      {children}
    </Checkbox>
  );
}

function Wordless({ label }: { label: string }): React.JSX.Element {
  const [checked, setChecked] = useState(false);

  return <Checkbox label={label} checked={checked} onChange={setChecked} />;
}

function Checkboxes(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="checkbox-states" title="States">
        <Stack gap={GAP.CONTROL} align={ALIGN.START}>
          <Held start={false}>Include my name and email</Held>
          <Held start>Archive runs that succeed</Held>
          <Checkbox checked={false} mixed onChange={() => undefined}>
            Every server, some chosen
          </Checkbox>
          <Checkbox checked disabled onChange={() => undefined}>
            Unavailable while sending
          </Checkbox>
        </Stack>
      </CatalogSection>
      <CatalogSection id="checkbox-wordless" title="Without words, a task list's markers">
        <Stack gap={GAP.CONTROL} align={ALIGN.START}>
          <Wordless label="Send the invite" />
          <Checkbox label="Pick a date" checked disabled onChange={() => undefined} />
        </Stack>
      </CatalogSection>
      <CatalogSection id="checkbox-choice" title="A choice list's size, for the box over its rows">
        <Stack gap={GAP.CONTROL} align={ALIGN.START}>
          {[
            { checked: false, mixed: false },
            { checked: false, mixed: true },
            { checked: true, mixed: false },
          ].map((state) => (
            <Checkbox
              key={`${state.checked}-${state.mixed}`}
              size={CHECKBOX_SIZE.CHOICE}
              {...state}
              onChange={() => undefined}
            >
              Select all
            </Checkbox>
          ))}
        </Stack>
      </CatalogSection>
      <CatalogSection id="checkbox-detail" title="A detail under its words">
        <div className="catalog-narrow">
          <WithDetail />
        </div>
      </CatalogSection>
      <CatalogSection id="checkbox-beside" title="Words beside it, holding a card of their own">
        <div className="catalog-narrow">
          <WithWordsBeside />
        </div>
      </CatalogSection>
      <CatalogSection id="checkbox-narrow" title="Narrow column, long words">
        <div className="catalog-narrow">
          <Held start>
            Send the transcript of this call, its description, and the screenshots attached to it
            with the report
          </Held>
        </div>
      </CatalogSection>
    </>
  );
}

export const CHECKBOXES_EXAMPLE: Example = {
  id: "checkboxes",
  title: "Checkboxes",
  Render: Checkboxes,
};
