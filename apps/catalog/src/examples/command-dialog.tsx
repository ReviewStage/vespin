import { APP_COMMAND, commandKeys, SHORTCUT_KEY, shortcutKeys } from "@repo/settings/shortcuts";
import { BUTTON_VARIANT, Button, LastLine, Shortcut, Switch } from "@repo/ui";
import { COMMAND_PRESENTATION, CommandDialog, type CommandGroup } from "@repo/ui/command";
import { GLYPH } from "@repo/ui/icons";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function paletteGroups(close: () => void): CommandGroup[] {
  return [
    {
      id: "tasks",
      label: "Tasks",
      items: [
        {
          id: "task-41",
          lead: "APP-41",
          icon: <GLYPH.TASK />,
          label: "Add a shortcut for new tasks",
          detail: "app",
          words: "APP-41 Add a shortcut for new tasks app",
          onSelect: close,
        },
        {
          id: "task-42",
          lead: "APP-42",
          icon: <GLYPH.TASK />,
          label: "Fix the login page on a phone's narrow screen",
          detail: "web",
          words: "APP-42 Fix the login page on a phone's narrow screen web",
          onSelect: close,
        },
      ],
      note: "Couldn't load archived tasks.",
    },
    {
      id: "actions",
      label: "Actions",
      items: [
        {
          id: "new-task",
          icon: <GLYPH.ADD />,
          label: "New task",
          hint: <Shortcut keys={commandKeys(APP_COMMAND.NEW_TASK)} spoken />,
          words: "New task",
          onSelect: close,
        },
        {
          id: "settings",
          icon: <GLYPH.SETTINGS />,
          label: "Open Settings",
          words: "Open Settings preferences",
          opens: true,
          onSelect: close,
        },
        {
          id: "archive",
          icon: <GLYPH.ARCHIVE />,
          label: "Archive task",
          detail: "No task is open",
          words: "Archive task",
          disabled: true,
          onSelect: close,
        },
      ],
    },
  ];
}

function matching(groups: readonly CommandGroup[], query: string): CommandGroup[] {
  const typed = query.trim().toLowerCase();

  return groups.map((group) => ({
    ...group,
    items: group.items.filter((item) => item.words.toLowerCase().includes(typed)),
  }));
}

function PaletteFoot(): React.JSX.Element {
  return (
    <>
      <span>
        <Shortcut keys={shortcutKeys({ key: SHORTCUT_KEY.ENTER, bare: true })} /> Open
      </span>
      <span>
        <Shortcut keys={shortcutKeys({ key: SHORTCUT_KEY.ESCAPE, bare: true })} /> Close
      </span>
    </>
  );
}

function CommandDialogExample(): React.JSX.Element {
  const [palette, setPalette] = useState(false);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(false);
  const [pageQuery, setPageQuery] = useState("");
  const [picker, setPicker] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [fast, setFast] = useState(false);

  return (
    <>
      <CatalogSection id="command-dialog-palette" title="A palette, its groups, keys and notes">
        <Button
          variant={BUTTON_VARIANT.OUTLINE}
          aria-haspopup="dialog"
          onClick={() => {
            setQuery("");
            setPalette(true);
          }}
        >
          Open the palette
        </Button>
        <CommandDialog
          open={palette}
          query={query}
          onQueryChange={setQuery}
          onOpenChange={setPalette}
          label="Command palette"
          placeholder="Search tasks and actions"
          groups={matching(
            paletteGroups(() => setPalette(false)),
            query,
          )}
          foot={<PaletteFoot />}
        />
      </CatalogSection>
      <CatalogSection id="command-dialog-page" title="Drawn as a page, its headings' presses">
        <Button
          variant={BUTTON_VARIANT.OUTLINE}
          aria-haspopup="dialog"
          onClick={() => {
            setPageQuery("");
            setPage(true);
          }}
        >
          Open as a page
        </Button>
        <CommandDialog
          open={page}
          query={pageQuery}
          onQueryChange={setPageQuery}
          onOpenChange={setPage}
          label="Search"
          placeholder="Search tasks and actions"
          presentation={COMMAND_PRESENTATION.PAGE}
          head={<strong>Search</strong>}
          groups={matching(
            paletteGroups(() => setPage(false)),
            pageQuery,
          ).map((group) => ({
            ...group,
            act: { label: "Show all", onPress: () => setPage(false) },
          }))}
        />
      </CatalogSection>
      <CatalogSection id="command-dialog-controls" title="Controls and a last line under the list">
        <Button
          variant={BUTTON_VARIANT.OUTLINE}
          aria-haspopup="dialog"
          onClick={() => {
            setPickerQuery("");
            setPicker(true);
          }}
        >
          Open with controls
        </Button>
        <CommandDialog
          open={picker}
          query={pickerQuery}
          onQueryChange={setPickerQuery}
          onOpenChange={setPicker}
          label="Tasks"
          placeholder="Search tasks and actions"
          groups={matching(
            paletteGroups(() => setPicker(false)),
            pickerQuery,
          )}
          controls={
            <>
              <div className="flex items-center gap-control-gap border-t border-border px-ui-12 py-ui-8">
                Fast <Switch label="Fast" checked={fast} onChange={setFast} />
              </div>
              <LastLine line={{ words: "Your Codex plan" }} unmasked />
            </>
          }
        />
      </CatalogSection>
    </>
  );
}

export const COMMAND_DIALOG_EXAMPLE: Example = {
  id: "command-dialog",
  title: "Command dialog",
  Render: CommandDialogExample,
};
