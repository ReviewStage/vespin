import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import {
  AVATAR_SIZE,
  Avatar,
  PlusIcon,
  Shortcut,
  TileColumn,
  TileColumnAction,
  TileColumnItem,
  TileColumnList,
  TitleSearch,
  WorkspaceTilePress,
} from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const WORKSPACES = [
  { id: "workspace-ada", name: "Ada Lovelace" },
  { id: "workspace-relay", name: "Relay" },
  { id: "workspace-ledger", name: "Ledger" },
] as const;

function Tiles(): React.JSX.Element {
  const [shown, setShown] = useState<string>(WORKSPACES[0].id);

  return (
    <TileColumn label="Workspaces">
      <TileColumnList>
        {WORKSPACES.map((workspace) => (
          <TileColumnItem key={workspace.id}>
            <WorkspaceTilePress
              label={workspace.name}
              current={workspace.id === shown}
              onPress={() => setShown(workspace.id)}
            >
              <Avatar name={workspace.name} id={workspace.id} size={AVATAR_SIZE.CARD} />
            </WorkspaceTilePress>
          </TileColumnItem>
        ))}
      </TileColumnList>
      <TileColumnAction label="New workspace" icon={<PlusIcon />} onPress={() => undefined} />
    </TileColumn>
  );
}

function Searches(): React.JSX.Element {
  const [asked, setAsked] = useState(0);

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div style={{ width: 576 }}>
        <TitleSearch
          shortcut={<Shortcut chord={APP_SHORTCUTS[APP_COMMAND.COMMAND_PALETTE].chord} />}
          onPress={() => setAsked(asked + 1)}
        >
          Search Relay
        </TitleSearch>
      </div>
      <div style={{ width: 200 }}>
        <TitleSearch
          shortcut={<Shortcut chord={APP_SHORTCUTS[APP_COMMAND.COMMAND_PALETTE].chord} />}
          onPress={() => setAsked(asked + 1)}
        >
          Search a workspace with a long name
        </TitleSearch>
      </div>
    </div>
  );
}

function WindowFrameExample(): React.JSX.Element {
  return (
    <>
      <CatalogSection
        id="window-frame-tiles"
        title="The workspaces' column: a tile to a workspace, the one shown ringed"
      >
        <Tiles />
      </CatalogSection>
      <CatalogSection
        id="window-frame-search"
        title="The title bar's search: a measure wide, and in a narrow bar its words fading out"
      >
        <Searches />
      </CatalogSection>
    </>
  );
}

export const WINDOW_FRAME_EXAMPLE: Example = {
  id: "window-frame",
  title: "Window frame",
  Render: WindowFrameExample,
};
