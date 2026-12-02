import { type ReactNode, useEffect, useState } from "react";
import { MinimizeIcon } from "../../icons/lucide-glyphs.js";
import { PICTURE_STATE, type PictureState } from "../../picture-read.js";
import { AgentPointer, type AgentPointerKind } from "../agent-pointer/agent-pointer.js";
import { APP_ICON_SIZE, AppIcon } from "../app-icon/app-icon.js";
import { BUTTON_SIZE, IconButton } from "../button/button.js";
import { CARD_CORNER, CARD_LOOK, CARD_PADDING, CARD_SHADOW, Card } from "../card/card.js";
import { CardPress } from "../card-press/card-press.js";
import { CHIP_LOOK, CHIP_SIZE, Chip, ChipName, StaticChip } from "../chip/chip.js";
import { MarkedWords, type WordsMark } from "../marked-words/marked-words.js";
import { Menu, useMenu } from "../menu/menu.js";
import { PictureStandIn } from "../picture-set/picture-set.js";
import { PICTURE_TILE_FACE, PictureTile } from "../picture-tile/picture-tile.js";
import { SPINNER_SIZE, SpinnerRing } from "../spinner/spinner.js";
import { TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import { Tooltip } from "../tooltip/hint.js";
import { WorkingMark } from "../working-mark/working-mark.js";

const WORDS = {
  MINIMIZE: "Minimize",
  SHOW_ON_MAC: (name: string) => `Show ${name} on your Mac`,
  FORWARD: (name: string) => `Bring ${name} forward`,
  MORE: "More apps this turn",
  MORE_COUNT: (count: number) => `${String(count)} more apps`,
  RESTORE: "Show the apps' windows",
  APPS_COUNT: (count: number) => `${String(count)} apps`,
} as const;

const MOST_BEHIND = 2;

const PILE_PLACE = [
  "z-3",
  "z-2 -ms-actor-overlap",
  "z-1 -ms-actor-overlap",
  "-ms-actor-overlap",
] as const;

const BEHIND_INSET = ["mx-app-window-peek", "mx-app-window-peek-twice"] as const;

export interface StackedPointer {
  readonly x: number;
  readonly y: number;
  readonly kind: AgentPointerKind;
  readonly move: string;
  readonly shown: boolean;
}

export interface StackedApp {
  readonly id: string;
  readonly name: string;
  readonly iconSrc?: string | undefined;
  readonly window?:
    | {
        readonly state: PictureState;
        readonly width: number;
        readonly height: number;
        readonly pointer?: StackedPointer | undefined;
      }
    | undefined;
  readonly card?: ReactNode;
  readonly mark?: WordsMark | undefined;
}

interface LandedWindow {
  readonly url: string;
  readonly width: number;
  readonly height: number;
}

function landedWith(
  landed: ReadonlyMap<string, LandedWindow>,
  app: string,
  picture: LandedWindow,
): ReadonlyMap<string, LandedWindow> {
  return new Map(landed).set(app, picture);
}

function useLandedWindow(app: StackedApp): LandedWindow | undefined {
  const window = app.window;
  const [landed, setLanded] = useState<ReadonlyMap<string, LandedWindow>>(new Map());
  const held = landed.get(app.id);

  const next =
    window?.state.kind === PICTURE_STATE.READY
      ? { url: window.state.url, width: window.width, height: window.height }
      : undefined;

  if (held === undefined && next !== undefined) setLanded(landedWith(landed, app.id, next));
  const swap = held === undefined || next === undefined || held.url === next.url ? undefined : next;

  useEffect(() => {
    if (swap === undefined) return;
    let stands = true;
    const image = new Image();
    image.src = swap.url;
    image.decode().then(
      () => {
        if (stands) setLanded((was) => landedWith(was, app.id, swap));
      },
      () => undefined,
    );

    return () => {
      stands = false;
    };
  }, [app.id, swap?.url, swap?.width, swap?.height]);

  return held ?? next;
}

function IconPile({ apps }: { apps: readonly StackedApp[] }): React.JSX.Element {
  return (
    <span className="ui-app-icon-pile inline-flex items-center" aria-hidden="true">
      {apps.slice(0, PILE_PLACE.length).map((app, at) => (
        <span key={app.id} className={`relative inline-flex ${PILE_PLACE[at] ?? ""}`}>
          <AppIcon src={app.iconSrc} size={APP_ICON_SIZE.LINE} />
        </span>
      ))}
    </span>
  );
}

function WindowFace({
  app,
  landed,
}: {
  app: StackedApp;
  landed: LandedWindow | undefined;
}): React.JSX.Element {
  const window = app.window;

  if (landed !== undefined) {
    const pointer = window?.pointer;

    return (
      <>
        <img
          className="ui-app-window block h-auto max-h-app-window-tall w-auto max-w-full"
          src={landed.url}
          width={landed.width}
          height={landed.height}
          alt=""
        />
        {pointer === undefined ? null : (
          <AgentPointer
            x={pointer.x}
            y={pointer.y}
            kind={pointer.kind}
            move={pointer.move}
            shown={pointer.shown}
          />
        )}
      </>
    );
  }

  return (
    <span className="ui-app-window-stand-in flex h-app-window-tall items-center justify-center px-block-gap">
      {window?.state.kind === PICTURE_STATE.READING ? (
        <SpinnerRing size={SPINNER_SIZE.REGION} />
      ) : window?.state.kind === PICTURE_STATE.FAILED ? (
        <PictureStandIn
          state={PICTURE_STATE.FAILED}
          words={app.name}
          onRetry={window.state.retry}
          failure={window.state.failure}
        />
      ) : (
        <AppIcon src={app.iconSrc} size={APP_ICON_SIZE.CARD} />
      )}
    </span>
  );
}

function FrontWindow({ app, onOpen }: { app: StackedApp; onOpen: () => void }): React.JSX.Element {
  const landed = useLandedWindow(app);
  const failed = landed === undefined && app.window?.state.kind === PICTURE_STATE.FAILED;

  return (
    <span className="ui-app-window-ground flex h-app-window-tall items-center justify-center bg-muted">
      {failed ? (
        <WindowFace app={app} landed={landed} />
      ) : (
        <PictureTile name={app.name} face={PICTURE_TILE_FACE.FLUSH} onOpen={onOpen}>
          <WindowFace app={app} landed={landed} />
        </PictureTile>
      )}
    </span>
  );
}

function AppName({
  app,
  onShowApp,
}: {
  app: StackedApp;
  onShowApp: ((id: string) => void) | undefined;
}): React.JSX.Element {
  const face = (
    <>
      <AppIcon src={app.iconSrc} size={APP_ICON_SIZE.LINE} />
      <ChipName>
        <MarkedWords words={app.name} mark={app.mark} />
      </ChipName>
    </>
  );

  if (onShowApp === undefined) {
    return (
      <Tooltip label={app.name} card={app.card}>
        <StaticChip look={CHIP_LOOK.TOOLBAR} size={CHIP_SIZE.COMPACT}>
          {face}
        </StaticChip>
      </Tooltip>
    );
  }

  return (
    <Tooltip label={app.name} card={app.card}>
      <Chip
        look={CHIP_LOOK.TOOLBAR}
        size={CHIP_SIZE.COMPACT}
        aria-label={WORDS.SHOW_ON_MAC(app.name)}
        onClick={() => onShowApp(app.id)}
      >
        {face}
      </Chip>
    </Tooltip>
  );
}

function Behind({
  depth,
  children,
}: {
  depth: number;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <Card
      look={CARD_LOOK.SURFACE}
      corner={CARD_CORNER.CONTROL}
      padding={CARD_PADDING.NONE}
      shadow={CARD_SHADOW.SOFT}
      className={`ui-app-window-behind relative -mb-app-window-peek ${BEHIND_INSET[depth] ?? ""}`}
    >
      {children}
    </Card>
  );
}

function BehindTitle({
  app,
  using,
  depth,
  onPick,
}: {
  app: StackedApp;
  using: boolean;
  depth: number;
  onPick: (id: string) => void;
}): React.JSX.Element {
  return (
    <Behind depth={depth}>
      <CardPress label={WORDS.FORWARD(app.name)} onPress={() => onPick(app.id)}>
        <span className="flex min-w-0 items-center gap-icon-gap-regular pt-ui-4 pb-ui-12 ps-ui-8 pe-ui-8">
          <AppIcon src={app.iconSrc} size={APP_ICON_SIZE.LINE} />
          <Text
            variant={TEXT_VARIANT.LABEL}
            tone={using ? TEXT_TONE.DEFAULT : TEXT_TONE.MUTED}
            truncate
          >
            <MarkedWords words={app.name} mark={app.mark} />
          </Text>
          {using ? <WorkingMark /> : null}
        </span>
      </CardPress>
    </Behind>
  );
}

function BehindPile({
  apps,
  using,
  depth,
  onPick,
}: {
  apps: readonly StackedApp[];
  using: string | undefined;
  depth: number;
  onPick: (id: string) => void;
}): React.JSX.Element {
  const menu = useMenu(true);

  return (
    <Behind depth={depth}>
      <span className="flex items-center gap-ui-6 pt-ui-4 pb-ui-12 ps-ui-4 pe-ui-4">
        <Chip look={CHIP_LOOK.TOOLBAR} size={CHIP_SIZE.COMPACT} chevron {...menu.trigger()}>
          <IconPile apps={apps} />
          <ChipName>{WORDS.MORE_COUNT(apps.length)}</ChipName>
        </Chip>
        {apps.some((app) => app.id === using) ? <WorkingMark /> : null}
      </span>
      {menu.drawn === undefined ? null : (
        <Menu
          label={WORDS.MORE}
          menu={menu.drawn}
          groups={[
            apps.map((app) => ({
              key: app.id,
              label: app.name,
              icon: <AppIcon src={app.iconSrc} size={APP_ICON_SIZE.LINE} />,
              tag: app.id === using ? <WorkingMark /> : undefined,
              onSelect: () => onPick(app.id),
            })),
          ]}
          onClose={menu.close}
        />
      )}
    </Behind>
  );
}

export function AppWindowStack({
  label,
  apps,
  shown,
  using,
  onPick,
  onOpen,
  onMinimize,
  onShowApp,
  className,
}: {
  label: string;
  apps: readonly StackedApp[];
  shown?: string | undefined;
  using?: string | undefined;
  onPick: (id: string) => void;
  onOpen: () => void;
  onMinimize: () => void;
  onShowApp?: ((id: string) => void) | undefined;
  className?: string | undefined;
}): React.JSX.Element | null {
  const front = apps.find((app) => app.id === shown) ?? apps[0];

  if (front === undefined) return null;
  const others = apps.filter((app) => app !== front);
  const titled = others.length > MOST_BEHIND ? others.slice(0, MOST_BEHIND - 1) : others;
  const piled = others.slice(titled.length);

  return (
    <section
      className={`ui-app-window-stack ph-no-capture flex w-(--ui-app-window-width,var(--spacing-app-window-wide)) max-w-full flex-col ${className ?? ""}`}
      aria-label={label}
    >
      {piled.length === 0 ? null : (
        <BehindPile apps={piled} using={using} depth={titled.length} onPick={onPick} />
      )}
      {titled.toReversed().map((app, at) => (
        <BehindTitle
          key={app.id}
          app={app}
          using={app.id === using}
          depth={titled.length - 1 - at}
          onPick={onPick}
        />
      ))}
      <Card
        look={CARD_LOOK.SURFACE}
        corner={CARD_CORNER.CONTROL}
        padding={CARD_PADDING.FLUSH}
        shadow={CARD_SHADOW.SOFT}
        className="ui-app-window-front relative"
      >
        <div className="flex min-w-0 items-center gap-ui-4 border-b border-border p-ui-4">
          <AppName app={front} onShowApp={onShowApp} />
          {front.id === using ? <WorkingMark /> : null}
          <span className="flex-1" />
          <IconButton
            icon={<MinimizeIcon />}
            label={WORDS.MINIMIZE}
            size={BUTTON_SIZE.COMPACT}
            onClick={onMinimize}
          />
        </div>
        <FrontWindow app={front} onOpen={onOpen} />
      </Card>
    </section>
  );
}

export function AppStackPill({
  apps,
  using,
  onRestore,
  className,
}: {
  apps: readonly StackedApp[];
  using?: string | undefined;
  onRestore: () => void;
  className?: string | undefined;
}): React.JSX.Element | null {
  const named = apps.find((app) => app.id === using) ?? apps[0];

  if (named === undefined) return null;
  const pile = [named, ...apps.filter((app) => app !== named)];

  const words =
    using !== undefined || apps.length === 1 ? named.name : WORDS.APPS_COUNT(apps.length);

  return (
    <span className={`ui-app-stack-pill ph-no-capture inline-flex ${className ?? ""}`}>
      <Chip look={CHIP_LOOK.PILL} aria-label={WORDS.RESTORE} onClick={onRestore}>
        <IconPile apps={pile} />
        <ChipName>{words}</ChipName>
        {using === undefined ? null : <WorkingMark />}
      </Chip>
    </span>
  );
}
