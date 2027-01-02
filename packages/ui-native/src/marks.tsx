import {
  Circle,
  Gauge,
  HStack,
  Image,
  Rectangle,
  RoundedRectangle,
  ZStack,
} from "@expo/ui/swift-ui";
import {
  accessibilityHidden,
  accessibilityLabel,
  fixedSize,
  foregroundStyle,
  frame,
  gaugeStyle,
  lineLimit,
  monospacedDigit,
  offset,
  opacity,
  resizable,
  scaleEffect,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { identityLetter } from "@repo/brand/identity";
import { accountPictureAt, pinnedPictureUrl, slackAvatarUrl } from "@repo/features/account-picture";
import { emojiPresentation } from "@repo/features/emoji-wire";
import { GLYPH_STATE, GLYPH_STATE_WORDS } from "@repo/features/glyph-state";
import type { IntegrationProvider } from "@repo/features/integration-wire";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import {
  FACE_KIND_LOST,
  type FaceKindLost,
  pictureFailureOf,
} from "@repo/features/picture-failure";
import type { PlanRing } from "@repo/features/provider-room-model";
import {
  TASK_PRIORITY_WORDS,
  TASK_STATUS_TONE,
  TASK_STATUS_WORDS,
} from "@repo/features/task-standing-words";
import type { TaskPriority, TaskStatus } from "@repo/features/task-wire";
import { repositoryOwnerPictureUrl } from "@repo/features/tasks-model";
import type { ConnectAgent } from "@repo/features/write-via";
import { createContext, memo, type ReactNode, useContext, useState } from "react";
import { Image as Photo, PixelRatio, useColorScheme, View } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { useFaceLost } from "./face-lost.js";
import { font } from "./font.js";
import { GLYPH, type Glyph, glyphImage, UNASSIGNED_UNDER } from "./glyph.js";
import { HostedViews } from "./hosted-views.js";
import { INTEGRATION_MARK_ASSET } from "./integration-marks.js";
import { cornerDot, replayPrivate, workingBreath } from "./interactions.js";
import {
  MANAGER_FACE_EMOJI_SCALE,
  MANAGER_FACE_GLYPH_SCALE,
  managerFaceAsset,
  managerFaceGlyph,
  managerFaceInk,
} from "./manager-face-look.js";
import {
  HARNESS_MARK_ASSET,
  LETTER_SCALE,
  REPOSITORY_CORNER,
  STATUS_DOT_SCALE,
  TILE_GLYPH_SCALE,
  TILE_MARK_SCALE,
  TILE_ROUNDING,
  WORKING_SIDE,
} from "./mark-look.js";
import { useImageInk, useRowInk, useRowTint } from "./selection-ink.js";
import {
  PRIORITY_MARK_SYMBOL,
  PRIORITY_MARK_TONE,
  priorityMarkUnder,
  STATUS_MARK_SYMBOL,
} from "./status-mark-model.js";
import { Text } from "./text.js";
import { type StatusTone, toneColor, useColors } from "./tokens/colors.js";
import { ON_IDENTITY } from "./tokens/identity-hues.js";
import { GLYPH_GAP, MARK_SIZE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE, type TypeRole } from "./tokens/type.js";
import { usageRingShare } from "./usage-ring-model.js";
import { APP_MARK, VIA_MARK } from "./via-mark-model.js";
import { tileHue } from "./workspace-tile-model.js";

const FADED_OPACITY = 0.45;

export function AttentionDot() {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.DOT);

  return (
    <Circle
      modifiers={[
        frame({ width: size, height: size }),
        foregroundStyle(colors.ATTENTION),
        accessibilityHidden(),
      ]}
    />
  );
}

export function UnreadDot({
  unread,
  faded = false,
}: {
  readonly unread: boolean;
  readonly faded?: boolean;
}) {
  const colors = useColors();
  const dot = useScaledSize(MARK_SIZE.UNREAD);

  return (
    <Circle
      modifiers={[
        frame({ width: dot, height: dot }),
        foregroundStyle(colors.ACCENT),
        opacity(unread ? (faded ? FADED_OPACITY : 1) : 0),
        unread ? accessibilityLabel("Unread") : accessibilityHidden(),
      ]}
    />
  );
}

export function ToneGlyph({
  glyph,
  tone,
  textStyle = TYPE_ROLE.TIME,
  hidden = false,
}: {
  readonly glyph: Glyph;
  readonly tone: StatusTone;
  readonly textStyle?: TypeRole;
  readonly hidden?: boolean;
}) {
  const colors = useColors();
  const ink = useImageInk(toneColor(colors, tone));

  return (
    <Image
      {...glyphImage(glyph)}
      {...ink.color}
      modifiers={[
        font({ textStyle }),
        ...ink.modifiers,
        ...(hidden ? [accessibilityHidden()] : []),
      ]}
    />
  );
}

export function PrivateMark() {
  const colors = useColors();
  const ink = useImageInk(colors.TEXT_MUTED);

  return (
    <Image
      {...glyphImage(GLYPH.PRIVATE)}
      {...ink.color}
      modifiers={[
        font({ textStyle: TYPE_ROLE.TIME }),
        ...ink.modifiers,
        accessibilityHidden(),
        replayPrivate(),
      ]}
    />
  );
}

export const TaskStatusMark = memo(function TaskStatusMark({
  status,
  size: given = MARK_SIZE.GLYPH,
}: {
  readonly status: TaskStatus;
  readonly size?: number | undefined;
}) {
  const colors = useColors();
  const size = useScaledSize(given);
  const ink = useImageInk(toneColor(colors, TASK_STATUS_TONE[status]));

  return (
    <Image
      {...glyphImage(STATUS_MARK_SYMBOL[status])}
      size={size}
      {...ink.color}
      modifiers={[...ink.modifiers, accessibilityLabel(TASK_STATUS_WORDS[status])]}
    />
  );
});

export function RepositoryPicture({
  repository,
  size,
}: {
  readonly repository: string;
  readonly size: number;
}) {
  const colors = useColors();
  const address = repositoryOwnerPictureUrl(repository);
  const [failed, setFailed] = useState<string | undefined>(undefined);
  const shown = address !== failed;

  return (
    <ZStack modifiers={[frame({ width: size, height: size }), accessibilityHidden()]}>
      {shown ? null : (
        <Image {...glyphImage(GLYPH.REPOSITORY)} size={size} color={colors.TEXT_MUTED} />
      )}
      {shown ? (
        <AvatarPhoto
          address={address}
          size={size}
          corner={size * REPOSITORY_CORNER}
          onFail={() => setFailed(address)}
        />
      ) : null}
    </ZStack>
  );
}

export function TaskPriorityMark({ priority }: { readonly priority: TaskPriority }) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.GLYPH);
  const ink = toneColor(colors, PRIORITY_MARK_TONE[priority]);

  const lit = (
    <Image
      {...glyphImage(PRIORITY_MARK_SYMBOL[priority])}
      size={size}
      color={ink}
      modifiers={[accessibilityLabel(TASK_PRIORITY_WORDS[priority])]}
    />
  );

  const under = priorityMarkUnder(priority);

  if (under === undefined) return lit;

  return (
    <ZStack>
      <Image
        {...glyphImage(under.glyph)}
        size={size}
        color={ink}
        modifiers={[opacity(under.opacity), accessibilityHidden()]}
      />
      {lit}
    </ZStack>
  );
}

export function UnassignedMark({ size }: { readonly size: number }) {
  const colors = useColors();
  const ink = useImageInk(colors.TEXT_MUTED);

  return (
    <ZStack>
      <Image
        {...glyphImage(UNASSIGNED_UNDER.glyph)}
        size={size}
        {...ink.color}
        modifiers={[...ink.modifiers, opacity(UNASSIGNED_UNDER.opacity), accessibilityHidden()]}
      />
      <Image
        {...glyphImage(GLYPH.UNASSIGNED)}
        size={size}
        {...ink.color}
        modifiers={[...ink.modifiers, accessibilityHidden()]}
      />
    </ZStack>
  );
}

export const FACE_KIND = {
  PERSON: "person",
  APP: "app",
} as const;

export type FaceKind = (typeof FACE_KIND)[keyof typeof FACE_KIND];

export type Face = {
  readonly name: string;
  readonly id?: string | undefined;
  readonly picture?: string | undefined;
  readonly kind?: FaceKind | undefined;
  readonly bot?: boolean | undefined;
};

type AvatarProps = {
  readonly name: string;
  readonly size?: number | undefined;
};

export function AvatarPhoto({
  address,
  size,
  corner = size / 2,
  kind = FACE_KIND_LOST.AVATAR,
  onFail,
}: {
  readonly address: string;
  readonly size: number;
  readonly corner?: number | undefined;
  readonly kind?: FaceKindLost | undefined;
  readonly onFail: () => void;
}) {
  const lost = useFaceLost();
  const round = { width: size, height: size, borderRadius: corner, overflow: "hidden" } as const;

  return (
    <HostedViews>
      <View
        style={round}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Photo
          source={{ uri: address }}
          onError={({ nativeEvent }) => {
            lost(address, pictureFailureOf(nativeEvent.error), kind);
            onFail();
          }}
          style={round}
        />
      </View>
    </HostedViews>
  );
}

export function Avatar({
  name,
  size = MARK_SIZE.AVATAR,
  picture,
  kind = FACE_KIND.PERSON,
  id = name,
  placeholder = false,
}: AvatarProps & {
  readonly picture?: string | undefined;
  readonly kind?: FaceKind | undefined;
  readonly id?: string | undefined;
  readonly placeholder?: boolean | undefined;
}) {
  const colors = useColors();
  const dark = useColorScheme() === "dark";
  const pinned = pinnedPictureUrl(picture) ?? slackAvatarUrl(picture);
  const [failed, setFailed] = useState<string | undefined>(undefined);
  const photographed = pinned !== undefined && pinned !== failed;
  const corner = kind === FACE_KIND.APP ? size * TILE_ROUNDING : size / 2;

  return (
    <ZStack modifiers={[frame({ width: size, height: size }), accessibilityLabel(name)]}>
      {photographed ? null : (
        <>
          <RoundedRectangle
            cornerRadius={corner}
            modifiers={[foregroundStyle(placeholder ? colors.CHIP_EDGE : tileHue(id, dark))]}
          />
          {placeholder ? null : (
            <Text
              modifiers={[
                font({ size: size * LETTER_SCALE, weight: "semibold", design: "rounded" }),
                foregroundStyle(ON_IDENTITY),
                accessibilityHidden(),
              ]}
            >
              {identityLetter(name)}
            </Text>
          )}
        </>
      )}
      {photographed ? (
        <AvatarPhoto
          address={accountPictureAt(pinned, size * PixelRatio.get())}
          size={size}
          corner={corner}
          onFail={() => setFailed(pinned)}
        />
      ) : null}
    </ZStack>
  );
}

export function AgentTile({
  harness,
  size = MARK_SIZE.AVATAR,
  face,
  working = false,
}: {
  readonly harness?: ModelProvider | undefined;
  readonly size?: number | undefined;
  readonly face?: ManagerFaceValue | undefined;
  readonly working?: boolean | undefined;
}) {
  const showsWork = useFacesShowWork();
  const colors = useColors();
  const glyph = size * TILE_GLYPH_SCALE;

  if (face !== undefined) return <ManagerFace face={face} size={size} working={working} />;

  if (working && showsWork) {
    return (
      <ZStack modifiers={[frame({ width: size, height: size }), accessibilityHidden()]}>
        <WorkingMark />
      </ZStack>
    );
  }

  return (
    <ZStack modifiers={[frame({ width: size, height: size }), accessibilityHidden()]}>
      {harness === undefined ? (
        <Image
          {...glyphImage(GLYPH.AGENT)}
          size={glyph}
          color={colors.TEXT}
          modifiers={[accessibilityHidden()]}
        />
      ) : (
        <HarnessMark provider={harness} size={size * TILE_MARK_SCALE} />
      )}
    </ZStack>
  );
}

export const MANAGER_FACE_SEAT = {
  MARK: "mark",
  WORDS: "words",
} as const;

export type ManagerFaceSeat = (typeof MANAGER_FACE_SEAT)[keyof typeof MANAGER_FACE_SEAT];

export const FACE_DISC = {
  LEAST: MARK_SIZE.FACE_DISC_LEAST,
  SCALE: 0.5,
  MARK_SCALE: 2 / 3,
  OUT: SPACE_OFF_GRID.S0_5,
} as const;

const FacesShowWorkContext = createContext(true);

export function FacesAtRest({ children }: { readonly children: ReactNode }) {
  return <FacesShowWorkContext value={false}>{children}</FacesShowWorkContext>;
}

export function useFacesShowWork(): boolean {
  return useContext(FacesShowWorkContext);
}

export const ManagerFace = memo(function ManagerFace({
  face,
  size,
  working: asked = false,
  seat = MANAGER_FACE_SEAT.MARK,
}: {
  readonly face: ManagerFaceValue;
  readonly size: number;
  readonly working?: boolean | undefined;
  readonly seat?: ManagerFaceSeat | undefined;
}) {
  const showsWork = useFacesShowWork();
  const working = asked && showsWork;
  const colors = useColors();
  const dark = useColorScheme() === "dark";
  const disc = Math.max(FACE_DISC.LEAST, size * FACE_DISC.SCALE);
  const glyph = managerFaceGlyph(face);

  return (
    <ZStack
      alignment="bottomTrailing"
      modifiers={[frame({ width: size, height: size }), accessibilityHidden()]}
    >
      {glyph !== undefined ? (
        <Image
          {...glyphImage(glyph)}
          color={managerFaceInk(face, dark, colors.TEXT)}
          modifiers={[
            font({ size: size * MANAGER_FACE_GLYPH_SCALE }),
            frame({ width: size, height: size }),
          ]}
        />
      ) : face.emoji === undefined ? (
        <Image
          assetName={managerFaceAsset(face, working)}
          modifiers={[resizable(), frame({ width: size, height: size })]}
        />
      ) : (
        <Text
          modifiers={[
            font({ size: size * MANAGER_FACE_EMOJI_SCALE }),
            lineLimit(1),
            fixedSize(),
            frame({ width: size, height: size }),
          ]}
        >
          {emojiPresentation(face.emoji)}
        </Text>
      )}
      {working && seat === MANAGER_FACE_SEAT.MARK ? (
        <ZStack
          modifiers={[
            frame({ width: disc, height: disc }),
            offset({ x: FACE_DISC.OUT, y: FACE_DISC.OUT }),
          ]}
        >
          <Circle modifiers={[foregroundStyle(colors.GROUND)]} />
          <WorkingMark side={disc * FACE_DISC.MARK_SCALE} />
        </ZStack>
      ) : null}
    </ZStack>
  );
});

export function HarnessMark({
  provider,
  size = MARK_SIZE.FACE,
}: {
  readonly provider: ModelProvider;
  readonly size?: number | undefined;
}) {
  const colors = useColors();

  return (
    <Image
      assetName={HARNESS_MARK_ASSET[provider]}
      modifiers={[
        resizable(),
        frame({ width: size, height: size }),
        foregroundStyle(colors.TEXT),
        accessibilityHidden(),
      ]}
    />
  );
}

export function ConnectAppMark({
  agent,
  size,
}: {
  readonly agent: ConnectAgent;
  readonly size: number;
}) {
  const colors = useColors();
  const mark = APP_MARK[agent];

  if (mark.kind === VIA_MARK.GLYPH) {
    return (
      <Image
        {...glyphImage(mark.glyph)}
        size={size}
        color={colors.TEXT}
        modifiers={[accessibilityHidden()]}
      />
    );
  }

  return (
    <Image
      assetName={mark.asset}
      modifiers={[
        resizable(),
        frame({ width: size, height: size }),
        foregroundStyle(colors.TEXT),
        accessibilityHidden(),
      ]}
    />
  );
}

export function FileTypeMark({
  asset,
  size = MARK_SIZE.GLYPH,
}: {
  readonly asset: string;
  readonly size?: number | undefined;
}) {
  return (
    <Image
      assetName={asset}
      modifiers={[resizable(), frame({ width: size, height: size }), accessibilityHidden()]}
    />
  );
}

export function IntegrationMark({
  provider,
  size,
  ink,
}: {
  readonly provider: IntegrationProvider;
  readonly size: number;
  readonly ink: string;
}) {
  return (
    <Image
      assetName={INTEGRATION_MARK_ASSET[provider]}
      modifiers={[
        resizable(),
        frame({ width: size, height: size }),
        foregroundStyle(ink),
        accessibilityHidden(),
      ]}
    />
  );
}

export function FailedMark() {
  const colors = useColors();
  const ink = useImageInk(colors.DANGER);

  return (
    <Image
      {...glyphImage(GLYPH.FAILED)}
      {...ink.color}
      modifiers={[
        font({ textStyle: TYPE_ROLE.TIME }),
        ...ink.modifiers,
        accessibilityLabel(GLYPH_STATE_WORDS[GLYPH_STATE.FAILED]),
      ]}
    />
  );
}

export function WorkingMark({ side: given }: { readonly side?: number | undefined } = {}) {
  const colors = useColors();
  const ink = useRowInk(colors.TEXT_MUTED);
  const scaled = useScaledSize(WORKING_SIDE);
  const side = given ?? scaled;

  return (
    <Rectangle
      modifiers={[
        workingBreath(),
        frame({ width: side, height: side }),
        ...ink,
        accessibilityLabel(GLYPH_STATE_WORDS[GLYPH_STATE.WORKING]),
      ]}
    />
  );
}

export function MachineMark({
  glyph,
  tone,
  size,
}: {
  readonly glyph: Glyph;
  readonly tone: StatusTone;
  readonly size: number;
}) {
  const colors = useColors();

  return (
    <ZStack
      modifiers={[
        frame({ width: size, height: size }),
        cornerDot({
          color: toneColor(colors, tone),
          size: size * STATUS_DOT_SCALE,
          gap: MARK_SIZE.CORNER_DOT_GAP,
          bottom: true,
        }),
        accessibilityHidden(),
      ]}
    >
      <Image {...glyphImage(glyph)} size={size} color={colors.TEXT_MUTED} />
    </ZStack>
  );
}

const GAUGE_SIDE = 58;

export function UsageGauge({ ring, size }: { readonly ring: PlanRing; readonly size: number }) {
  const colors = useColors();
  const mark = useScaledSize(MARK_SIZE.SMALL_GLYPH);

  return (
    <ZStack modifiers={[frame({ width: size, height: size }), accessibilityHidden()]}>
      <Gauge
        value={usageRingShare(ring.usedPercent)}
        modifiers={[
          gaugeStyle("circularCapacity"),
          tint(colors.TEXT_MUTED),
          scaleEffect(size / GAUGE_SIDE),
          frame({ width: size, height: size }),
        ]}
      />
      <HarnessMark provider={ring.provider} size={mark} />
    </ZStack>
  );
}

export function subTasksHeard(done: number, total: number): string {
  return `${done} of ${total} sub-tasks finished`;
}

export function SubTaskProgress({
  done,
  total,
}: {
  readonly done: number;
  readonly total: number;
}) {
  const colors = useColors();
  const ink = useRowInk(colors.TEXT_MUTED);
  const ring = useRowTint(colors.WORKING);
  const size = useScaledSize(MARK_SIZE.INLINE_GLYPH);

  return (
    <HStack spacing={GLYPH_GAP.COMPACT} modifiers={[accessibilityHidden(true)]}>
      <Gauge
        value={total > 0 ? done / total : 0}
        modifiers={[
          gaugeStyle("circularCapacity"),
          ...ring,
          scaleEffect(size / GAUGE_SIDE),
          frame({ width: size, height: size }),
        ]}
      />
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.TIME }),
          monospacedDigit(),
          ...ink,
          lineLimit(1),
          fixedSize(),
        ]}
      >
        {`${done}/${total}`}
      </Text>
    </HStack>
  );
}
