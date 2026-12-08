import type { ComputerApp } from "@repo/features/agent-parts";
import type { AgentTranscriptMessage } from "@repo/features/agent-wire";
import { type AppsInUse, appsInUse } from "@repo/features/apps-in-use";
import { machineName, type ThisMac } from "@repo/features/machine-name";
import { ACT_KIND } from "@repo/host/acts";
import { AGENT_POINTER_KIND, AppStackPill, AppWindowStack } from "@repo/ui";
import { PICTURE_STATE } from "@repo/ui/picture-read";
import { useMutation } from "@tanstack/react-query";
import { memo, type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import { pressMutation } from "../act-mutations.js";
import { useThisMac } from "../machine-name.js";
import { useKeptPicture, useKeptPictures, useKeptPictureViewer } from "./agent-pictures.js";
import { useOnThatMac } from "./computer-permission-note.js";
import { useShared } from "./kept-draws.js";
import { MacAppChipCard } from "./mac-app-card.js";
import { MachineOwnerFace } from "./workspace-machines.js";

const LABEL = "Apps in use";

const ON_MACHINE = " on ";

function titleOf(app: ComputerApp, apps: readonly ComputerApp[], thisMac: ThisMac): string {
  const machine = app.machine;
  const folded = app.name.toLowerCase();

  const twinned = apps.some(
    (other) =>
      other !== app && other.name.toLowerCase() === folded && other.machine?.id !== machine?.id,
  );

  if (!twinned || machine === undefined) return app.name;

  return `${app.name}${ON_MACHINE}${machineName({ deviceId: machine.id, name: machine.name }, [], thisMac)}`;
}

const STACKS_DOWN = new Set<string>();

function appOfId(apps: readonly ComputerApp[], id: string): ComputerApp | undefined {
  return apps.find((each) => each.id === id);
}

export function useAppsDocked(
  lines: readonly AgentTranscriptMessage[],
  working: boolean,
): ReturnType<typeof appsInUse> {
  return useShared(useMemo(() => appsInUse(lines, working), [lines, working]));
}

export const ComputerDock = memo(function ComputerDock({
  agentId,
  inUse,
  working,
  onRoom,
}: {
  agentId: string;
  inUse: AppsInUse | undefined;
  working: boolean;
  onRoom: (room: number) => void;
}): ReactNode {
  const top = inUse?.apps[0];
  const [turn, setTurn] = useState(0);
  const [wasWorking, setWasWorking] = useState(working);

  if (wasWorking !== working) {
    setWasWorking(working);

    if (working) setTurn(turn + 1);
  }

  if (inUse === undefined || top === undefined) return null;

  return (
    <AppsFloat
      key={turn}
      agentId={agentId}
      inUse={inUse}
      top={top}
      working={working}
      onRoom={onRoom}
    />
  );
});

function useRoomTaken(onRoom: (room: number) => void) {
  const float = useRef<HTMLDivElement>(null);
  const said = useRef(onRoom);
  said.current = onRoom;

  useLayoutEffect(() => {
    const element = float.current;

    if (element === null) return;

    const measure = () => {
      const margin = Number.parseFloat(getComputedStyle(element).marginBlockEnd);
      said.current(element.getBoundingClientRect().height + (Number.isFinite(margin) ? margin : 0));
    };

    measure();
    const heard = new ResizeObserver(measure);
    heard.observe(element);

    return () => {
      heard.disconnect();
      said.current(0);
    };
  }, []);

  return float;
}

function AppsFloat({
  agentId,
  inUse,
  top,
  working,
  onRoom,
}: {
  agentId: string;
  inUse: AppsInUse;
  top: ComputerApp;
  working: boolean;
  onRoom: (room: number) => void;
}): ReactNode {
  const float = useRoomTaken(onRoom);
  const { open, viewer } = useKeptPictureViewer();
  const onThatMac = useOnThatMac(agentId);
  const thisMac = useThisMac();
  const { mutate: showApp } = useMutation(pressMutation(ACT_KIND.MAC_APP_SHOW));
  const [putDown, setPutDown] = useState(() => STACKS_DOWN.has(agentId));
  const [doneOpen, setDoneOpen] = useState(false);
  const [picked, setPicked] = useState<string>();
  const [pickedOver, setPickedOver] = useState(top.id);

  if (pickedOver !== top.id) {
    setPickedOver(top.id);
    setPicked(undefined);
  }

  const front = (picked === undefined ? undefined : appOfId(inUse.apps, picked)) ?? top;
  const window = useKeptPicture(front.window?.id);
  const icons = useKeptPictures(inUse.apps.map((each) => each.icon));
  const down = working ? putDown : !doneOpen;
  const using = inUse.using ? top.id : undefined;
  const cursor = inUse.cursor;

  const pointer =
    cursor === undefined
      ? undefined
      : {
          x: cursor.x,
          y: cursor.y,
          kind: cursor.pressed ? AGENT_POINTER_KIND.CLICK : AGENT_POINTER_KIND.MOVE,
          move: cursor.callId,
          shown: working,
        };

  const apps = inUse.apps.map((each, at) => {
    const icon = icons[at];
    const iconSrc = icon?.kind === PICTURE_STATE.READY ? icon.url : undefined;
    const name = titleOf(each, inUse.apps, thisMac);

    const mark =
      name === each.name || each.machine === undefined
        ? undefined
        : {
            at: each.name.length + ON_MACHINE.length,
            mark: <MachineOwnerFace userId={each.machine.owner.userId} />,
          };

    const card = (
      <MacAppChipCard
        name={each.name}
        bundleId={each.bundleId}
        iconSrc={iconSrc}
        machine={each.machine}
        inUse={each.id === using}
      />
    );

    return each === front && front.window !== undefined
      ? {
          id: each.id,
          name,
          iconSrc,
          card,
          mark,
          window: {
            state: window,
            width: front.window.width,
            height: front.window.height,
            pointer: cursor?.app === each.id ? pointer : undefined,
          },
        }
      : { id: each.id, name, iconSrc, card, mark };
  });

  const putAway = () => {
    if (!working) return setDoneOpen(false);
    STACKS_DOWN.add(agentId);
    setPutDown(true);
  };

  const bringBack = () => {
    if (!working) return setDoneOpen(true);
    STACKS_DOWN.delete(agentId);
    setPutDown(false);
  };

  const windows = inUse.apps.flatMap((each) =>
    each.window === undefined ? [] : [{ picture: each.window, words: each.name }],
  );

  return (
    <div className="agent-computer-dock">
      <div ref={float} className="agent-computer-float">
        {down ? (
          <AppStackPill apps={apps} using={using} onRestore={bringBack} />
        ) : (
          <AppWindowStack
            label={LABEL}
            apps={apps}
            shown={front.id}
            using={using}
            onPick={setPicked}
            onMinimize={putAway}
            onOpen={() => {
              const first = front.window ?? windows[0]?.picture;

              if (first !== undefined) open(windows, first.id);
            }}
            onShowApp={
              onThatMac === true && front.bundleId !== undefined
                ? (id) => {
                    const bundleId = appOfId(inUse.apps, id)?.bundleId;

                    if (bundleId !== undefined) showApp({ bundleId });
                  }
                : undefined
            }
          />
        )}
      </div>
      {viewer}
    </div>
  );
}
