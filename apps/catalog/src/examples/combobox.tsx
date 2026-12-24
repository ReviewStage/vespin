import {
  APP_ICON_SIZE,
  AppIcon,
  COMBOBOX_LIST_HEIGHT,
  ComboboxList,
  ComboboxListBox,
  type ComboboxOption,
  ComboboxOptionItem,
  ComposeIcon,
  comboboxOptionId,
  DocumentIcon,
  FolderIcon,
  SearchField,
  useComboboxField,
} from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const MENTIONS: readonly ComboboxOption[] = [
  { id: "readme", label: "README.md", icon: <DocumentIcon />, detail: "docs" },
  { id: "src", label: "src/", icon: <FolderIcon />, detail: "packages/ui" },
  { id: "files", label: "Files and folders", icon: <FolderIcon />, detail: "2 files", opens: true },
];

const PHONE_ICON = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="a" x2="0" y2="1"><stop offset="0" stop-color="#5ac8fa"/><stop offset="1" stop-color="#1d6fe0"/></linearGradient></defs><rect x="4" y="4" width="56" height="56" rx="13" fill="url(#a)"/><rect x="22" y="12" width="20" height="40" rx="5" fill="#0b0d12"/><rect x="24" y="15" width="16" height="34" rx="3" fill="#e8f2ff"/></svg>',
)}`;

const NOTES_ICON = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="4" y="4" width="56" height="56" rx="13" fill="#fff" stroke="#d8d8d8"/><path d="M4 17a13 13 0 0 1 13-13h30a13 13 0 0 1 13 13v5H4z" fill="#f7c948"/><rect x="12" y="32" width="40" height="3" rx="1.5" fill="#c9c9c9"/><rect x="12" y="42" width="30" height="3" rx="1.5" fill="#c9c9c9"/></svg>',
)}`;

const APPS: readonly ComboboxOption[] = [
  { id: "computer", label: "Computer", icon: <AppIcon size={APP_ICON_SIZE.LINE} /> },
  {
    id: "simulator",
    label: "Simulator",
    icon: <AppIcon src={PHONE_ICON} size={APP_ICON_SIZE.LINE} />,
    detail: "Running",
  },
  {
    id: "notes",
    label: "Notes",
    icon: <AppIcon src={NOTES_ICON} size={APP_ICON_SIZE.LINE} />,
    detail: "Always allowed",
  },
  { id: "xcode", label: "Xcode", icon: <AppIcon size={APP_ICON_SIZE.LINE} /> },
];

function Mentions({
  options,
  group = "Files and folders",
}: {
  options: readonly ComboboxOption[];
  group?: string;
}): React.JSX.Element {
  const [active, setActive] = useState(0);

  return (
    <div className="catalog-popover catalog-column">
      <ComboboxList
        label="Mention"
        groups={options.length === 0 ? [] : [{ label: group, options }]}
        active={active}
        onActiveChange={setActive}
        onChoose={setActive}
        empty="Nothing matches"
      />
    </div>
  );
}

const MODELS: readonly ComboboxOption[] = [
  { id: "opus", label: "Opus", detail: "High", current: true },
  { id: "sonnet", label: "Sonnet", hint: "Not on this plan", disabled: true, current: false },
  { id: "haiku", label: "Haiku", hint: "⌘3", current: false },
];

function Models(): React.JSX.Element {
  const [active, setActive] = useState(0);

  const keys = useComboboxField({
    open: true,
    active,
    count: MODELS.length,
    skipped: (index) => MODELS[index]?.disabled === true,
    controls: "catalog-models",
    activeId: comboboxOptionId("catalog-models", active),
    onActiveChange: setActive,
    onChoose: setActive,
  });

  return (
    <div className="catalog-popover catalog-column">
      <ComboboxList
        id="catalog-models"
        label="Model"
        groups={[{ label: "Models", options: MODELS }]}
        active={active}
        onActiveChange={setActive}
        onChoose={setActive}
        steer={keys}
        note="Loading more models"
      />
    </div>
  );
}

function EngineRows(): React.JSX.Element {
  return (
    <div className="catalog-popover catalog-column">
      <ComboboxListBox aria-label="Results">
        <ComboboxOptionItem
          option={{ id: "new-task", label: "New task", icon: <ComposeIcon />, hint: "⌘N" }}
          aria-selected={false}
        />
        <ComboboxOptionItem
          option={{ id: "readme", label: "README.md", icon: <DocumentIcon />, detail: "docs" }}
          aria-selected
        />
        <ComboboxOptionItem
          option={{ id: "src", label: "src/", icon: <FolderIcon />, detail: "packages/ui" }}
          aria-selected={false}
        />
        <ComboboxOptionItem
          option={{
            id: "task",
            lead: "ACME-42",
            label: "Teammate invitations",
            icon: <DocumentIcon />,
            detail: "relay",
          }}
          aria-selected={false}
        />
      </ComboboxListBox>
    </div>
  );
}

const FILES = Array.from({ length: 12 }, (_, index) => ({
  id: `file-${index}`,
  label: `notes-${index + 1}.md`,
  icon: <DocumentIcon />,
  detail: "docs/notes",
}));

function EngineFill(): React.JSX.Element {
  return (
    <div className="catalog-popover catalog-column catalog-palette">
      <SearchField label="Search files" value="notes" onChange={() => undefined} />
      <ComboboxListBox aria-label="Files" height={COMBOBOX_LIST_HEIGHT.FILL}>
        {FILES.map((option, index) => (
          <ComboboxOptionItem key={option.id} option={option} aria-selected={index === 0} />
        ))}
      </ComboboxListBox>
    </div>
  );
}

function Comboboxes(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="combobox-list" title="A list standing alone, under an editor's words">
        <Mentions options={MENTIONS} />
      </CatalogSection>
      <CatalogSection id="combobox-list-empty" title="A list standing alone, nothing matching">
        <Mentions options={[]} />
      </CatalogSection>
      <CatalogSection
        id="combobox-list-apps"
        title="The apps on the developer's Mac, under an agent's words"
      >
        <Mentions options={APPS} group="Apps" />
      </CatalogSection>
      <CatalogSection
        id="combobox-list-steered"
        title="A list with no field: a dimmed option, the chosen one, and a note"
      >
        <Models />
      </CatalogSection>
      <CatalogSection id="combobox-engine-rows" title="Rows and a box a list engine owns">
        <EngineRows />
      </CatalogSection>
      <CatalogSection
        id="combobox-engine-fill"
        title="A list engine's box filling a short card, scrolling inside itself"
      >
        <EngineFill />
      </CatalogSection>
    </>
  );
}

export const COMBOBOX_EXAMPLE: Example = {
  id: "combobox",
  title: "Combobox",
  Render: Comboboxes,
};
