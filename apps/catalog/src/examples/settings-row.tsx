import { PRODUCT_NAME } from "@repo/features/product-name";
import { APP_COMMAND, APP_SHORTCUTS, shortcutKeys } from "@repo/settings/shortcuts";
import {
  AccountWords,
  AVATAR_SIZE,
  Avatar,
  BUTTON_TYPE,
  BUTTON_VARIANT,
  Button,
  EditActions,
  GAP,
  Inline,
  JUSTIFY,
  MARK_PROVIDER,
  type MarkProvider,
  MoreButton,
  PlusIcon,
  PROVIDER_MARK_SIZE,
  ProviderMark,
  RepositoryLines,
  SETTINGS_ROW_ALIGN,
  SETTINGS_ROW_CONTROLS,
  SETTINGS_ROW_DENSITY,
  SETTINGS_ROW_INDENT,
  SETTINGS_ROW_REACH,
  SETTINGS_ROW_STATE,
  SETTINGS_ROWS_LOOK,
  Select,
  SettingsActionRow,
  SettingsAttentionMark,
  SettingsConnectedMark,
  SettingsFacts,
  SettingsFoldRow,
  SettingsInfoMark,
  SettingsLinkRow,
  SettingsRow,
  SettingsRowActSlot,
  SettingsRowControlHold,
  SettingsRowMark,
  SettingsRowStateLine,
  SettingsRowsFold,
  SettingsRowsLookProvider,
  SettingsRowValue,
  SettingsSection,
  Shortcut,
  Stack,
  TEXT_ELEMENT,
  TEXT_FIELD_SIZE,
  TEXT_FIELD_TYPE,
  TEXT_FONT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextField,
} from "@repo/ui";
import { ExternalLinkIcon } from "@repo/ui/icons";
import { useState } from "react";
import { CATALOG_FAILURE } from "../catalog-failure";
import type { Example } from "../example";
import { CatalogSection } from "../section";
import { HeldSwitch } from "./held-switch";

const NOTE =
  "Migrations are generated with pnpm db:generate and checked in beside the change that needs them, never written by hand, so every branch's database can be rebuilt from its own history, and a reviewer reads the schema change beside the code.";

function Rows(): React.JSX.Element {
  return (
    <SettingsSection>
      <SettingsRow
        label="Launch at login"
        description={`${PRODUCT_NAME} opens with the Mac, in the menu bar.`}
      >
        {(control) => <HeldSwitch label="Launch at login" control={control} />}
      </SettingsRow>
      <SettingsRow
        label="ada.lovelace@analytical-engine.example"
        description="Signed in with GitHub"
        leading={<Avatar name="Ada Lovelace" size={AVATAR_SIZE.ACCOUNT} decorative />}
      >
        {() => <Button variant={BUTTON_VARIANT.OUTLINE}>Sign out</Button>}
      </SettingsRow>
      <SettingsRow label="Delete account">
        {() => <Button variant={BUTTON_VARIANT.DANGER_OUTLINE}>Delete account</Button>}
      </SettingsRow>
      <SettingsRow
        label="Show captions"
        description="Words the call hears stand under its video."
        error={{ words: "The setting could not be saved. Try again.", failure: CATALOG_FAILURE }}
      >
        {(control) => <HeldSwitch label="Show captions" control={control} />}
      </SettingsRow>
      <SettingsRow
        label="Live transcripts"
        adornment={<SettingsInfoMark note="Shown while an agent speaks" />}
      >
        {(control) => <HeldSwitch label="Live transcripts" control={control} />}
      </SettingsRow>
      <SettingsRow
        label="Archive an agent's run once its pull request merges into the default branch"
        description="Runs whose branch acme/a-repository-whose-name-runs-long-and-longer merged stop showing in the sidebar."
      >
        {(control) => (
          <Button variant={BUTTON_VARIANT.OUTLINE} aria-describedby={control["aria-describedby"]}>
            Choose repositories
          </Button>
        )}
      </SettingsRow>
    </SettingsSection>
  );
}

function Mark({ provider }: { provider: MarkProvider }) {
  return <ProviderMark provider={provider} size={PROVIDER_MARK_SIZE.ROW} />;
}

function KeyForm(): React.JSX.Element {
  const [key, setKey] = useState("");

  return (
    <form className="catalog-settings-key" noValidate onSubmit={(event) => event.preventDefault()}>
      <TextField
        type={TEXT_FIELD_TYPE.PASSWORD}
        label="Linear API key"
        placeholder="Paste your Linear API key"
        value={key}
        onChange={setKey}
      />
      <Button variant={BUTTON_VARIANT.OUTLINE}>Cancel</Button>
      <Button type={BUTTON_TYPE.SUBMIT} variant={BUTTON_VARIANT.PRIMARY}>
        Save
      </Button>
    </form>
  );
}

function SlottedRows(): React.JSX.Element {
  return (
    <SettingsSection>
      <SettingsRow
        label="Show captions"
        adornment={<SettingsAttentionMark note="Needs a microphone" />}
      >
        {(control) => <HeldSwitch label="Show captions" control={control} />}
      </SettingsRow>
      <SettingsRow
        label="Linear"
        leading={<Mark provider={MARK_PROVIDER.LINEAR} />}
        below={() => <KeyForm />}
        error={{
          words: "Linear did not accept this key. Check it and try again.",
          failure: CATALOG_FAILURE,
        }}
      >
        {() => null}
      </SettingsRow>
      <SettingsRow
        label="GitHub"
        description="Add accounts and choose repositories on GitHub."
        leading={<Mark provider={MARK_PROVIDER.GITHUB} />}
      >
        {() => <Button variant={BUTTON_VARIANT.OUTLINE}>Manage on GitHub</Button>}
      </SettingsRow>
      <SettingsRow
        indent={SETTINGS_ROW_INDENT.MARK}
        label="acme"
        description="Connected"
        leading={<Mark provider={MARK_PROVIDER.GITHUB} />}
      >
        {() => null}
      </SettingsRow>
      <SettingsRow
        indent={SETTINGS_ROW_INDENT.MARK}
        label="ada-lovelace"
        description="Suspended on GitHub"
        leading={<Mark provider={MARK_PROVIDER.GITHUB} />}
      >
        {() => null}
      </SettingsRow>
    </SettingsSection>
  );
}

function PressRows(): React.JSX.Element {
  return (
    <SettingsSection>
      <SettingsRow
        label="GitHub"
        description="Add accounts and choose repositories on GitHub."
        leading={<Mark provider={MARK_PROVIDER.GITHUB} />}
      >
        {() => (
          <>
            <Button variant={BUTTON_VARIANT.OUTLINE} icon={<PlusIcon />}>
              Add repository
            </Button>
            <Button variant={BUTTON_VARIANT.OUTLINE} icon={<ExternalLinkIcon aria-hidden="true" />}>
              Manage on GitHub
            </Button>
          </>
        )}
      </SettingsRow>
      <SettingsRow
        label="Sentry"
        description="Not installed. Install to start automations from Sentry alerts."
        leading={<Mark provider={MARK_PROVIDER.SENTRY} />}
      >
        {() => <Button variant={BUTTON_VARIANT.OUTLINE}>Install for workspace</Button>}
      </SettingsRow>
    </SettingsSection>
  );
}

function StateRows(): React.JSX.Element {
  return (
    <SettingsSection>
      <SettingsRow
        label="GitHub"
        leading={
          <SettingsRowMark>
            <Mark provider={MARK_PROVIDER.GITHUB} />
          </SettingsRowMark>
        }
        description="2 accounts, 14 repositories"
      >
        {() => <Button variant={BUTTON_VARIANT.OUTLINE}>Manage</Button>}
      </SettingsRow>
      <SettingsRow
        label="Linear"
        leading={
          <SettingsRowMark>
            <Mark provider={MARK_PROVIDER.LINEAR} />
          </SettingsRowMark>
        }
        description={
          <SettingsRowStateLine state={SETTINGS_ROW_STATE.ATTENTION}>
            The key expired
          </SettingsRowStateLine>
        }
      >
        {() => <Button variant={BUTTON_VARIANT.OUTLINE}>Reconnect</Button>}
      </SettingsRow>
      <SettingsRow
        label="Linear"
        leading={
          <SettingsRowMark>
            <Mark provider={MARK_PROVIDER.LINEAR} />
          </SettingsRowMark>
        }
        adornment={<SettingsConnectedMark note="Connected" />}
        description="alex@example.com"
      />
      <SettingsRow label="Voice" adornment={<SettingsAttentionMark note="Needs an API key" />}>
        {() => null}
      </SettingsRow>
      <SettingsRow
        label="Ada Lovelace"
        description="ada@example.com"
        end={() => <SettingsRowActSlot />}
      >
        {() => <SettingsRowValue>Admin</SettingsRowValue>}
      </SettingsRow>
      <SettingsRow
        label={NOTE}
        description="Saved 2 days ago by Ada Lovelace"
        align={SETTINGS_ROW_ALIGN.FIRST_LINE}
        controls={SETTINGS_ROW_CONTROLS.BESIDE}
        end={() => <MoreButton thing="Memory" />}
      >
        {() => <SettingsRowValue>12 recalls</SettingsRowValue>}
      </SettingsRow>
      <SettingsRow label="Install script">{() => <SettingsRowControlHold />}</SettingsRow>
    </SettingsSection>
  );
}

function FactsLine(): React.JSX.Element {
  return (
    <Inline justify={JUSTIFY.BETWEEN}>
      <SettingsFacts>
        <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.INHERIT}>
          <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.INHERIT} font={TEXT_FONT.MONO}>
            sk-…a1b2
          </Text>
          , added Oct 12
        </Text>
      </SettingsFacts>
      <Button variant={BUTTON_VARIANT.OUTLINE}>Connected</Button>
    </Inline>
  );
}

function CompactRows(): React.JSX.Element {
  return (
    <div className="catalog-popover catalog-settings-narrow">
      <SettingsRow density={SETTINGS_ROW_DENSITY.COMPACT} label="Wrapping">
        {(control) => <HeldSwitch label="Wrapping" control={control} />}
      </SettingsRow>
      <SettingsRow
        density={SETTINGS_ROW_DENSITY.COMPACT}
        label="Minimize inline comments"
        description="Comments fold to a mark beside their line."
      >
        {(control) => <HeldSwitch label="Minimize inline comments" control={control} />}
      </SettingsRow>
      <SettingsRow
        density={SETTINGS_ROW_DENSITY.COMPACT}
        label="Line numbers"
        error={{ words: "The setting could not be saved. Try again.", failure: CATALOG_FAILURE }}
      >
        {(control) => <HeldSwitch label="Line numbers" control={control} />}
      </SettingsRow>
    </div>
  );
}

function EditedRows(): React.JSX.Element {
  const [typed, setTyped] = useState("pnpm test");
  const [editing, setEditing] = useState(true);

  const words = (children: React.ReactNode) => (
    <Text as="span" variant={TEXT_VARIANT.LABEL} font={TEXT_FONT.MONO}>
      {children}
    </Text>
  );

  return (
    <>
      <SettingsSection title="Always allowed">
        <SettingsRow
          editing={editing}
          controls={SETTINGS_ROW_CONTROLS.BESIDE}
          label={words(
            editing ? (
              <TextField
                label="Command"
                size={TEXT_FIELD_SIZE.INLINE}
                value={typed}
                onChange={setTyped}
                onEnter={() => setEditing(false)}
                onEscape={() => setEditing(false)}
              />
            ) : (
              `${typed} *`
            ),
          )}
          description="Added 2h ago by you"
        >
          {() =>
            editing ? (
              <EditActions
                leave="Cancel"
                saving={false}
                canSave={typed.trim() !== ""}
                onLeave={() => setEditing(false)}
                onSave={() => setEditing(false)}
              />
            ) : (
              <Button variant={BUTTON_VARIANT.QUIET} onClick={() => setEditing(true)}>
                Edit
              </Button>
            )
          }
        </SettingsRow>
        <SettingsRow label={words("git status *")} description="Added 3w ago by you" />
      </SettingsSection>
      <SettingsSection title="Setup scripts">
        <SettingsRow label="acme/api" controls={SETTINGS_ROW_CONTROLS.BESIDE}>
          {() => (
            <EditActions
              leave="Discard"
              saving={false}
              canSave={false}
              onLeave={() => undefined}
              onSave={() => undefined}
              deletes="Delete script"
            />
          )}
        </SettingsRow>
      </SettingsSection>
    </>
  );
}

function ListRows(): React.JSX.Element {
  const commands = [
    APP_SHORTCUTS[APP_COMMAND.COMMAND_PALETTE],
    APP_SHORTCUTS[APP_COMMAND.FIND_PREVIOUS],
    APP_SHORTCUTS[APP_COMMAND.DELETE],
  ];

  return (
    <SettingsSection title="General">
      {commands.map((command) => (
        <SettingsRow key={command.label} density={SETTINGS_ROW_DENSITY.LIST} label={command.label}>
          {() => <Shortcut keys={shortcutKeys(command.chord)} value spoken />}
        </SettingsRow>
      ))}
    </SettingsSection>
  );
}

function FoldRows(): React.JSX.Element {
  return (
    <SettingsSection>
      <SettingsRow label="GitHub" leading={<Mark provider={MARK_PROVIDER.GITHUB} />}>
        {() => <Button variant={BUTTON_VARIANT.OUTLINE}>Manage on GitHub</Button>}
      </SettingsRow>
      <SettingsFoldRow
        indent={SETTINGS_ROW_INDENT.MARK}
        label="ada-lovelace"
        description="3 repositories"
        leading={<Mark provider={MARK_PROVIDER.GITHUB} />}
        foldLabel="ada-lovelace's repositories"
        defaultOpen
      >
        <RepositoryLines
          label="ada-lovelace's repositories"
          repositories={[
            { repository: "ada-lovelace/dotfiles" },
            { repository: "ada-lovelace/ada-lovelace.github.io" },
            {
              repository:
                "ada-lovelace/notes-on-the-analytical-engine-and-the-sketch-of-its-operation",
            },
          ]}
          pictures={undefined}
        />
      </SettingsFoldRow>
      <SettingsFoldRow
        indent={SETTINGS_ROW_INDENT.MARK}
        label="analytical-engine"
        description="24 repositories"
        leading={<Mark provider={MARK_PROVIDER.GITHUB} />}
        foldLabel="analytical-engine's repositories"
      >
        <RepositoryLines
          label="analytical-engine's repositories"
          repositories={Array.from({ length: 24 }, (_, at) => ({
            repository: `analytical-engine/part-${at + 1}`,
          }))}
          pictures={undefined}
        />
      </SettingsFoldRow>
      <SettingsFoldRow
        indent={SETTINGS_ROW_INDENT.MARK}
        label="byron"
        description="2 repositories"
        leading={<Mark provider={MARK_PROVIDER.GITHUB} />}
        foldLabel="byron's repositories"
        defaultOpen
        actions={() => <MoreButton thing="byron" />}
      >
        <RepositoryLines
          label="byron's repositories"
          repositories={[
            { repository: "byron/poems", token: true },
            { repository: "byron/letters", token: true },
          ]}
          pictures={undefined}
        />
      </SettingsFoldRow>
    </SettingsSection>
  );
}

function RowsFoldRows(): React.JSX.Element {
  return (
    <SettingsSection title="Connections">
      <SettingsRowsFold
        label="GitHub accounts"
        head={(chevron) => (
          <SettingsRow
            label="GitHub"
            description="Pull requests and repositories"
            leading={<Mark provider={MARK_PROVIDER.GITHUB} />}
            end={() => chevron}
          >
            {() => (
              <>
                <Button variant={BUTTON_VARIANT.OUTLINE} icon={<PlusIcon />}>
                  Add repository
                </Button>
                <Button
                  variant={BUTTON_VARIANT.OUTLINE}
                  icon={<ExternalLinkIcon aria-hidden="true" />}
                >
                  Manage on GitHub
                </Button>
              </>
            )}
          </SettingsRow>
        )}
        rows={
          <SettingsFoldRow
            indent={SETTINGS_ROW_INDENT.MARK}
            label="analytical-engine"
            description="3 repositories"
            leading={<Mark provider={MARK_PROVIDER.GITHUB} />}
            foldLabel="analytical-engine's repositories"
          >
            <RepositoryLines
              label="analytical-engine's repositories"
              repositories={[
                { repository: "analytical-engine/mill" },
                { repository: "analytical-engine/store" },
                { repository: "analytical-engine/cards" },
              ]}
              pictures={undefined}
            />
          </SettingsFoldRow>
        }
      />
      <SettingsRowsFold
        label="Slack settings"
        head={(chevron) => (
          <SettingsRow
            label="Slack"
            description="Agents read and post in your channels"
            leading={<Mark provider={MARK_PROVIDER.SLACK} />}
            end={() => (
              <>
                {chevron}
                <MoreButton thing="Slack" />
              </>
            )}
          >
            {() => (
              <Button variant={BUTTON_VARIANT.OUTLINE} icon={<PlusIcon />}>
                Add channel
              </Button>
            )}
          </SettingsRow>
        )}
        rows={
          <>
            <SettingsRow indent={SETTINGS_ROW_INDENT.MARK} label="Default repository">
              {() => <SettingsRowValue>analytical-engine/mill</SettingsRowValue>}
            </SettingsRow>
            <SettingsRow indent={SETTINGS_ROW_INDENT.MARK} label="# engineering">
              {() => <SettingsRowValue>Default</SettingsRowValue>}
            </SettingsRow>
            <SettingsRow label="Slack notifications">
              {(control) => <HeldSwitch label="Slack notifications" control={control} />}
            </SettingsRow>
          </>
        }
      />
      <SettingsRowsFold
        label="Sentry settings"
        head={(chevron) => (
          <SettingsRow
            label="Sentry"
            description="Issues, events, and releases"
            leading={<Mark provider={MARK_PROVIDER.SENTRY} />}
            end={() => (
              <>
                {chevron}
                <MoreButton thing="Sentry" />
              </>
            )}
          />
        )}
      />
    </SettingsSection>
  );
}

function LinkRows(): React.JSX.Element {
  const [opened, setOpened] = useState("Nothing opened yet");

  return (
    <Stack gap={GAP.CONTROL}>
      <SettingsSection title="Integrations">
        <SettingsLinkRow
          label="GitHub"
          adornment={<AccountWords>ada</AccountWords>}
          leading={<Mark provider={MARK_PROVIDER.GITHUB} />}
          description="Repositories, issues, and pull requests"
          onOpen={() => setOpened("Opened GitHub")}
        />
        <SettingsLinkRow
          label="Linear"
          adornment={<AccountWords>Acme</AccountWords>}
          leading={<Mark provider={MARK_PROVIDER.LINEAR} />}
          description={
            <SettingsRowStateLine state={SETTINGS_ROW_STATE.ATTENTION}>
              Sign-in expired
            </SettingsRowStateLine>
          }
          onOpen={() => setOpened("Opened Linear")}
          control={(control) => (
            <Button
              variant={BUTTON_VARIANT.OUTLINE}
              aria-describedby={control["aria-describedby"]}
              onClick={() => setOpened("Reconnecting Linear")}
            >
              Reconnect
            </Button>
          )}
        />
        <SettingsLinkRow
          label="Notion"
          leading={<Mark provider={MARK_PROVIDER.NOTION} />}
          description="Personal and Work"
          onOpen={() => setOpened("Opened Notion")}
        />
      </SettingsSection>
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        {opened}
      </Text>
    </Stack>
  );
}

function PhoneRows(): React.JSX.Element {
  const [effort, setEffort] = useState("high");

  return (
    <SettingsRowsLookProvider value={SETTINGS_ROWS_LOOK.PHONE}>
      <SettingsSection title="Preferences">
        <SettingsRow label="Effort" reach={SETTINGS_ROW_REACH.VALUE}>
          {() => (
            <Select
              aria-label="Effort"
              className="w-auto max-w-full"
              value={effort}
              options={[
                { value: "medium", label: "Medium" },
                { value: "high", label: "High" },
              ]}
              onChange={setEffort}
            />
          )}
        </SettingsRow>
        <SettingsRow
          label="Ada Lovelace"
          description="ada@example.com"
          reach={SETTINGS_ROW_REACH.MENU}
          end={() => <MoreButton thing="Ada Lovelace" />}
        >
          {() => <SettingsRowValue>Owner</SettingsRowValue>}
        </SettingsRow>
        <SettingsActionRow label="URL" value="example.com/acme" />
        <SettingsActionRow label="What's new" external />
        <SettingsActionRow label="Leave workspace" tone={TEXT_TONE.DANGER} />
        <SettingsActionRow
          label="Leave workspace"
          description="Transfer ownership before leaving."
          disabled
        />
      </SettingsSection>
    </SettingsRowsLookProvider>
  );
}

function SettingsRows(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="settings-row-wide" title="At a settings page's measure">
        <div className="catalog-settings">
          <Rows />
        </div>
      </CatalogSection>
      <CatalogSection id="settings-row-narrow" title="Narrower than 380px">
        <div className="catalog-settings catalog-settings-narrow">
          <Rows />
        </div>
      </CatalogSection>
      <CatalogSection id="settings-row-presses" title="Two presses, past 380px but too wide to fit">
        <div className="catalog-settings catalog-settings-between">
          <PressRows />
        </div>
      </CatalogSection>
      <CatalogSection id="settings-row-slots" title="Adornment, below, and indented">
        <div className="catalog-settings">
          <SlottedRows />
        </div>
      </CatalogSection>
      <CatalogSection id="settings-row-slots-narrow" title="The slots narrower than 380px">
        <div className="catalog-settings catalog-settings-narrow">
          <SlottedRows />
        </div>
      </CatalogSection>
      <CatalogSection id="settings-row-fold" title="Folding what a row owns">
        <div className="catalog-settings">
          <FoldRows />
        </div>
      </CatalogSection>
      <CatalogSection id="settings-row-fold-narrow" title="Folding narrower than 380px">
        <div className="catalog-settings catalog-settings-narrow">
          <FoldRows />
        </div>
      </CatalogSection>
      <CatalogSection id="settings-row-rows-fold" title="Folding the rows a row owns">
        <div className="catalog-settings">
          <RowsFoldRows />
        </div>
      </CatalogSection>
      <CatalogSection id="settings-row-link" title="Opening a page">
        <div className="catalog-settings">
          <LinkRows />
        </div>
      </CatalogSection>
      <CatalogSection id="settings-row-link-narrow" title="Opening a page narrower than 380px">
        <div className="catalog-settings catalog-settings-narrow">
          <LinkRows />
        </div>
      </CatalogSection>
      <CatalogSection id="settings-row-phone" title="On a phone, pressed anywhere">
        <div className="catalog-settings catalog-settings-narrow">
          <PhoneRows />
        </div>
      </CatalogSection>
      <CatalogSection id="settings-row-state" title="State, mark, and value">
        <div className="catalog-settings">
          <StateRows />
        </div>
      </CatalogSection>
      <CatalogSection id="settings-row-facts" title="Facts beside presses">
        <FactsLine />
        <div className="catalog-narrow">
          <FactsLine />
        </div>
      </CatalogSection>
      <CatalogSection id="settings-row-compact" title="Compact, in a popover">
        <CompactRows />
      </CatalogSection>
      <CatalogSection id="settings-row-edited" title="Edited in place, ringed with Cancel and Save">
        <div className="catalog-settings">
          <EditedRows />
        </div>
      </CatalogSection>
      <CatalogSection id="settings-row-list" title="List, a reference in a card">
        <div className="catalog-settings">
          <ListRows />
        </div>
      </CatalogSection>
    </>
  );
}

export const SETTINGS_ROW_EXAMPLE: Example = {
  id: "settings-row",
  title: "Settings row",
  Render: SettingsRows,
};
