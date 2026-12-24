import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  ENTER_KEY_HINT,
  FormField,
  GAP,
  SettingsRow,
  Stack,
  TEXT_AREA_GROW_LIMIT,
  TEXT_AREA_LOOK,
  TEXT_AREA_SUBMIT,
  TEXT_FIELD_AUTO_COMPLETE,
  TEXT_FIELD_FONT,
  TEXT_FIELD_INPUT_MODE,
  TEXT_FIELD_SIZE,
  TEXT_FIELD_TYPE,
  TEXT_FIELD_WIDTH,
  TEXT_TONE,
  Text,
  TextArea,
  TextAreaFrame,
  TextField,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { inputProblem } from "@repo/ui/reported-failure";
import { useId, useState } from "react";
import { CATALOG_FAILURE } from "../catalog-failure";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function Held({
  start,
  children,
}: {
  start: string;
  children: (value: string, onChange: (value: string) => void) => React.ReactNode;
}): React.JSX.Element {
  const [value, setValue] = useState(start);

  return <>{children(value, setValue)}</>;
}

function NumberHeld(): React.JSX.Element {
  const [count, setCount] = useState<number | undefined>(3);

  return (
    <FormField label="Retries">
      {(field) => (
        <TextField field={field} type={TEXT_FIELD_TYPE.NUMBER} value={count} onChange={setCount} />
      )}
    </FormField>
  );
}

function PercentHeld(): React.JSX.Element {
  const [percent, setPercent] = useState("80");

  return (
    <FormField label="Stop at">
      {(field) => (
        <TextField
          field={field}
          inputMode={TEXT_FIELD_INPUT_MODE.NUMERIC}
          suffix="%"
          width={TEXT_FIELD_WIDTH.NUMBER}
          value={percent}
          onChange={setPercent}
        />
      )}
    </FormField>
  );
}

const copyText = (text: string) => navigator.clipboard.writeText(text);

function SlottedFields(): React.JSX.Element {
  return (
    <Stack gap={GAP.FIELD}>
      <Held start="acme">
        {(value, onChange) => (
          <FormField label="URL path">
            {(field) => (
              <TextField field={field} prefix="example.com/" value={value} onChange={onChange} />
            )}
          </FormField>
        )}
      </Held>
      <Held start="release">
        {(value, onChange) => (
          <FormField label="Filter">
            {(field) => (
              <TextField
                field={field}
                prefix={<GLYPH.SEARCH />}
                clearable
                value={value}
                onChange={onChange}
              />
            )}
          </FormField>
        )}
      </Held>
      <Held start="https://mcp.example.com/sse">
        {(value, onChange) => (
          <FormField label="URL">
            {(field) => (
              <TextField
                field={field}
                font={TEXT_FIELD_FONT.MONO}
                clearable
                copy={copyText}
                value={value}
                onChange={onChange}
              />
            )}
          </FormField>
        )}
      </Held>
      <Held start="sk-synthetic-key">
        {(value, onChange) => (
          <FormField label="API key" error={inputProblem("That key has expired.")}>
            {(field) => (
              <TextField
                field={field}
                type={TEXT_FIELD_TYPE.PASSWORD}
                autoComplete={TEXT_FIELD_AUTO_COMPLETE.OFF}
                value={value}
                onChange={onChange}
              />
            )}
          </FormField>
        )}
      </Held>
      <Held start="A name that is nearly too">
        {(value, onChange) => (
          <FormField label="Name">
            {(field) => (
              <TextField field={field} counter maxLength={30} value={value} onChange={onChange} />
            )}
          </FormField>
        )}
      </Held>
      <TextField
        label="Address"
        size={TEXT_FIELD_SIZE.COMPACT}
        clearable
        value="localhost:3000"
        onChange={() => undefined}
      />
      <TextField label="Disabled" prefix="@" value="acme" onChange={() => undefined} disabled />
    </Stack>
  );
}

function SubmittedNote(): React.JSX.Element {
  const [reply, setReply] = useState("Looks good to me.");
  const [sent, setSent] = useState<string | undefined>(undefined);

  return (
    <Stack gap={GAP.FIELD}>
      <TextArea
        label="Reply"
        value={reply}
        onChange={setReply}
        rows={3}
        submitKey={TEXT_AREA_SUBMIT.MOD_ENTER}
        onSubmit={() => setSent(reply)}
      />
      <Text tone={TEXT_TONE.MUTED}>
        {sent === undefined ? "Nothing sent yet." : `Sent: ${sent}`}
      </Text>
      <TextArea label="Sending" value="On its way." onChange={() => undefined} rows={2} busy />
    </Stack>
  );
}

function MessageBox(): React.JSX.Element {
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState<string | undefined>(undefined);

  return (
    <Stack gap={GAP.FIELD}>
      <div className="catalog-message-box">
        <TextArea
          label="Message"
          placeholder="Message"
          look={TEXT_AREA_LOOK.BARE}
          grow
          growLimit={TEXT_AREA_GROW_LIMIT.NONE}
          rows={1}
          enterKeyHint={ENTER_KEY_HINT.SEND}
          value={message}
          onChange={setMessage}
          onSubmit={() => {
            setSent(message);
            setMessage("");
          }}
        />
      </div>
      <Text tone={TEXT_TONE.MUTED}>
        {sent === undefined ? "Nothing sent yet." : `Sent: ${sent}`}
      </Text>
    </Stack>
  );
}

const PROMPT = "Read the failing checks and open a pull request with the fix.";

const PROMPT_LIMIT = 200;

function RoomyFrame(): React.JSX.Element {
  const id = useId();
  const [expanded, setExpanded] = useState(false);

  return (
    <TextAreaFrame
      inputId={id}
      length={PROMPT.length}
      maxLength={PROMPT_LIMIT}
      counter
      expandable
      expanded={expanded}
      onToggle={() => setExpanded(!expanded)}
    >
      <div id={id} className="ui-ta__input">
        {PROMPT}
      </div>
    </TextAreaFrame>
  );
}

function TextFields(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="text-states" title="One line">
        <div className="catalog-column">
          <Stack gap={GAP.FIELD}>
            <Held start="">
              {(value, onChange) => (
                <FormField label="Workspace name">
                  {(field) => (
                    <TextField field={field} value={value} onChange={onChange} placeholder="Acme" />
                  )}
                </FormField>
              )}
            </Held>
            <Held start="Acme">
              {(value, onChange) => (
                <FormField
                  label="Workspace name"
                  error={{
                    words: "A workspace by that name already exists.",
                    failure: CATALOG_FAILURE,
                  }}
                >
                  {(field) => <TextField field={field} value={value} onChange={onChange} />}
                </FormField>
              )}
            </Held>
            <FormField label="Workspace name" description="Only an owner may rename it.">
              {(field) => (
                <TextField field={field} value="Acme" onChange={() => undefined} disabled />
              )}
            </FormField>
            <Held start="sk-synthetic-key">
              {(value, onChange) => (
                <FormField label="API key">
                  {(field) => (
                    <TextField
                      field={field}
                      type={TEXT_FIELD_TYPE.PASSWORD}
                      autoComplete={TEXT_FIELD_AUTO_COMPLETE.OFF}
                      value={value}
                      onChange={onChange}
                    />
                  )}
                </FormField>
              )}
            </Held>
            <Held start="0 9 * * 1-5">
              {(value, onChange) => (
                <FormField label="Cron">
                  {(field) => (
                    <TextField
                      field={field}
                      font={TEXT_FIELD_FONT.MONO}
                      spellCheck={false}
                      value={value}
                      onChange={onChange}
                    />
                  )}
                </FormField>
              )}
            </Held>
            <Held start="09:00">
              {(value, onChange) => (
                <FormField label="Time">
                  {(field) => (
                    <TextField
                      field={field}
                      type={TEXT_FIELD_TYPE.TIME}
                      value={value}
                      onChange={onChange}
                    />
                  )}
                </FormField>
              )}
            </Held>
            <NumberHeld />
            <PercentHeld />
          </Stack>
        </div>
      </CatalogSection>
      <CatalogSection id="text-slots" title="Prefix, clear, copy, reveal, and count">
        <div className="catalog-column">
          <SlottedFields />
        </div>
      </CatalogSection>
      <CatalogSection id="text-title" title="A page's title">
        <div className="catalog-column">
          <Held start="">
            {(value, onChange) => (
              <TextField
                label="Automation name"
                placeholder="Untitled automation"
                size={TEXT_FIELD_SIZE.TITLE}
                value={value}
                onChange={onChange}
              />
            )}
          </Held>
        </div>
      </CatalogSection>
      <CatalogSection id="text-area" title="Many lines">
        <div className="catalog-column">
          <Held start={"Plan the release.\nWrite the changelog."}>
            {(value, onChange) => (
              <FormField label="Prompt" description="What the automation asks its agent each run.">
                {(field) => <TextArea field={field} value={value} onChange={onChange} rows={3} />}
              </FormField>
            )}
          </Held>
        </div>
      </CatalogSection>
      <CatalogSection id="text-area-grow" title="Many lines, growing">
        <div className="catalog-column">
          <Held start="">
            {(value, onChange) => (
              <TextArea
                label="Feedback"
                placeholder="What happened, and what did you expect?"
                value={value}
                onChange={onChange}
                rows={5}
                grow
              />
            )}
          </Held>
        </div>
      </CatalogSection>
      <CatalogSection id="text-area-room" title="Many lines, with more room and a count">
        <div className="catalog-column">
          <Stack gap={GAP.FIELD}>
            <Held start={PROMPT}>
              {(value, onChange) => (
                <TextArea
                  label="Prompt"
                  value={value}
                  onChange={onChange}
                  maxLength={PROMPT_LIMIT}
                  counter
                  expandable
                />
              )}
            </Held>
            <TextArea label="Refused" value={PROMPT} onChange={() => undefined} rows={2} invalid />
            <TextArea label="Kept" value={PROMPT} onChange={() => undefined} rows={2} readOnly />
            <TextArea label="Off" value={PROMPT} onChange={() => undefined} rows={2} disabled />
            <RoomyFrame />
          </Stack>
        </div>
      </CatalogSection>
      <CatalogSection id="text-area-submit" title="Many lines, submitted with ⌘Return">
        <div className="catalog-column">
          <SubmittedNote />
        </div>
      </CatalogSection>
      <CatalogSection id="text-compact" title="Compact, in a bar">
        <div className="catalog-column">
          <Held start="localhost:3000">
            {(value, onChange) => (
              <TextField
                label="Address"
                placeholder="Search or type an address"
                size={TEXT_FIELD_SIZE.COMPACT}
                spellCheck={false}
                autoCorrect={false}
                selectOnFocus
                value={value}
                onChange={onChange}
              />
            )}
          </Held>
        </div>
      </CatalogSection>
      <CatalogSection id="text-area-bare" title="Many lines, bare in a message box">
        <div className="catalog-column">
          <MessageBox />
        </div>
      </CatalogSection>
      <CatalogSection id="text-settings-row" title="In a settings row, invalid">
        <div className="catalog-column">
          <Held start="every night">
            {(value, onChange) => (
              <SettingsRow
                label="Cron"
                error={inputProblem(`That isn't a schedule ${PRODUCT_NAME} can read.`)}
              >
                {(control) => (
                  <TextField
                    label="Cron"
                    describedBy={control["aria-describedby"]}
                    invalid={control["aria-invalid"]}
                    font={TEXT_FIELD_FONT.MONO}
                    spellCheck={false}
                    value={value}
                    onChange={onChange}
                  />
                )}
              </SettingsRow>
            )}
          </Held>
        </div>
      </CatalogSection>
      <CatalogSection id="text-narrow" title="Narrow column, long value">
        <div className="catalog-narrow">
          <Held start="acme/a-repository-whose-name-runs-past-its-column">
            {(value, onChange) => (
              <TextField label="Repository" value={value} onChange={onChange} />
            )}
          </Held>
        </div>
      </CatalogSection>
    </>
  );
}

export const TEXT_FIELDS_EXAMPLE: Example = {
  id: "text-fields",
  title: "Text fields",
  Render: TextFields,
};
