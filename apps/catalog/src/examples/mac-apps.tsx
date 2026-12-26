import {
  AGENT_POINTER_KIND,
  AgentPointer,
  APP_ICON_SIZE,
  AppIcon,
  AppStackPill,
  AppWindowStack,
  INLINE_REF_LOOK,
  Inline,
  InlineRef,
  MacAppCard,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { PICTURE_STATE } from "@repo/ui/picture-read";
import { CATALOG_FAILURE } from "../catalog-failure";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const ICON = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="a" x2="0" y2="1"><stop offset="0" stop-color="#5ac8fa"/><stop offset="1" stop-color="#1d6fe0"/></linearGradient></defs><rect x="4" y="4" width="56" height="56" rx="13" fill="url(#a)"/><rect x="22" y="12" width="20" height="40" rx="5" fill="#0b0d12"/><rect x="24" y="15" width="16" height="34" rx="3" fill="#e8f2ff"/></svg>',
)}`;

const PHONE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="236" height="512" viewBox="0 0 118 256"><rect width="118" height="256" rx="16" fill="#111"/><rect x="5" y="5" width="108" height="246" rx="12" fill="#f4f6fa"/><rect x="16" y="60" width="86" height="14" rx="3" fill="#fff" stroke="#cfd5df"/><rect x="16" y="82" width="86" height="14" rx="3" fill="#fff" stroke="#cfd5df"/><rect x="30" y="112" width="58" height="18" rx="6" fill="#1d6fe0"/></svg>',
)}`;

const EDITOR = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 320 200"><rect width="320" height="200" fill="#1f2125"/><rect width="320" height="20" fill="#2b2e33"/><circle cx="12" cy="10" r="4" fill="#ff5f57"/><circle cx="24" cy="10" r="4" fill="#febc2e"/><circle cx="36" cy="10" r="4" fill="#28c840"/><rect y="20" width="70" height="180" fill="#26292e"/><rect x="80" y="34" width="150" height="6" rx="3" fill="#7aa2f7"/><rect x="80" y="48" width="200" height="6" rx="3" fill="#9ece6a"/><rect x="80" y="62" width="120" height="6" rx="3" fill="#bb9af7"/></svg>',
)}`;

const MACHINE_CHIP = (
  <InlineRef look={INLINE_REF_LOOK.PILL} glyph={<GLYPH.DESKTOP />} kind="machine" label="Studio" />
);

function appCard(inUse: boolean): React.JSX.Element {
  return (
    <MacAppCard
      name="Simulator"
      bundleId="com.apple.iphonesimulator"
      iconSrc={ICON}
      inUse={inUse}
      machine={MACHINE_CHIP}
      alwaysAllowed
    />
  );
}

function Stack({
  apps,
  using,
}: {
  apps: Parameters<typeof AppWindowStack>[0]["apps"];
  using?: string;
}): React.JSX.Element {
  return (
    <AppWindowStack
      label="Apps in use"
      apps={apps}
      using={using}
      onPick={() => undefined}
      onOpen={() => undefined}
      onMinimize={() => undefined}
    />
  );
}

function ready(url: string, width: number, height: number) {
  return { state: { kind: PICTURE_STATE.READY, url }, width, height } as const;
}

function pointerAt(x: number, y: number) {
  return { x, y, kind: AGENT_POINTER_KIND.CLICK, move: "press" } as const;
}

const MORE_APPS = ["Notes", "Calculator", "Maps", "Music", "Preview"].map((name) => ({
  id: name,
  name,
  iconSrc: ICON,
}));

function MacApps(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="app-icon-seats" title="An app's icon at each seat, and none to draw">
        <Inline>
          <AppIcon src={ICON} size={APP_ICON_SIZE.LINE} />
          <AppIcon src={ICON} size={APP_ICON_SIZE.LEAD} />
          <AppIcon src={ICON} size={APP_ICON_SIZE.CARD} />
          <AppIcon size={APP_ICON_SIZE.LEAD} />
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            Line, lead, card, and an app with no icon
          </Text>
        </Inline>
      </CatalogSection>
      <CatalogSection id="agent-pointer" title="The agent's pointer: moved, pressed, typing">
        <Inline>
          {Object.values(AGENT_POINTER_KIND).map((kind) => (
            <div key={kind} className="catalog-pointer-ground">
              <AgentPointer x={0.4} y={0.4} kind={kind} move={kind} shown />
            </div>
          ))}
        </Inline>
      </CatalogSection>
      <CatalogSection id="app-window-stack" title="The apps an agent is using">
        <Inline>
          <Stack
            apps={[
              {
                id: "Simulator",
                name: "Simulator",
                iconSrc: ICON,
                window: { ...ready(PHONE, 236, 512), pointer: pointerAt(0.5, 0.47) },
              },
            ]}
            using="Simulator"
          />
          <Stack
            apps={[
              {
                id: "Xcode",
                name: "Xcode",
                window: { ...ready(EDITOR, 640, 400), pointer: pointerAt(0.97, 0.95) },
              },
              { id: "Simulator", name: "Simulator", iconSrc: ICON },
              { id: "Safari", name: "Safari" },
            ]}
            using="Simulator"
          />
          <Stack
            apps={[
              { id: "Xcode", name: "Xcode", window: ready(EDITOR, 640, 400) },
              { id: "Simulator", name: "Simulator", iconSrc: ICON },
              ...MORE_APPS,
            ]}
            using="Xcode"
          />
          <Stack
            apps={[
              {
                id: "Simulator",
                name: "Simulator",
                iconSrc: ICON,
                window: { state: { kind: PICTURE_STATE.READING }, width: 236, height: 512 },
              },
            ]}
          />
          <Stack
            apps={[
              {
                id: "Simulator",
                name: "Simulator",
                iconSrc: ICON,
                window: {
                  state: {
                    kind: PICTURE_STATE.FAILED,
                    retry: () => undefined,
                    failure: CATALOG_FAILURE,
                  },
                  width: 236,
                  height: 512,
                },
              },
            ]}
          />
        </Inline>
      </CatalogSection>
      <CatalogSection id="mac-app-card" title="An app's card, from a mention and from the stack">
        <Text>
          Check the build in{" "}
          <InlineRef
            look={INLINE_REF_LOOK.PILL}
            glyph={<AppIcon src={ICON} />}
            kind="app"
            label="Simulator"
            card={appCard(false)}
          />{" "}
          before you merge.
        </Text>
        <Inline>
          <Stack
            apps={[
              {
                id: "Simulator",
                name: "Simulator",
                iconSrc: ICON,
                window: ready(PHONE, 236, 512),
                card: appCard(true),
              },
              { id: "Xcode", name: "Xcode" },
            ]}
            using="Simulator"
          />
        </Inline>
      </CatalogSection>
      <CatalogSection id="app-stack-pill" title="The apps minimized, at work and done">
        <Inline>
          <AppStackPill
            apps={[
              { id: "Simulator", name: "Simulator", iconSrc: ICON },
              { id: "Xcode", name: "Xcode" },
              { id: "Safari", name: "Safari" },
            ]}
            using="Simulator"
            onRestore={() => undefined}
          />
          <AppStackPill
            apps={[
              { id: "Simulator", name: "Simulator", iconSrc: ICON },
              { id: "Xcode", name: "Xcode" },
              { id: "Safari", name: "Safari" },
            ]}
            onRestore={() => undefined}
          />
        </Inline>
      </CatalogSection>
    </>
  );
}

export const MAC_APPS_EXAMPLE: Example = {
  id: "mac-apps",
  title: "Mac apps",
  Render: MacApps,
};
