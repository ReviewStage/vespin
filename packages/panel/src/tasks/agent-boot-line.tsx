import { type AgentBoot, BOOT_PHASE, type BootFailure } from "@repo/features/agent-boot";
import {
  BOOT_WORDS,
  bootFailedWords,
  bootReadyWords,
  bootStartingWords,
} from "@repo/features/agent-boot-words";
import { AGENT_MACHINE, type AgentMachineKind } from "@repo/features/agent-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  ANNOUNCE,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  RetryIcon,
  TEXT_TONE,
  Text,
} from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import type { ComponentProps, ReactNode } from "react";
import { pressMutation } from "../act-mutations.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import { OnMachine } from "./transcript-blocks.js";
import { WorkingLine } from "./working-time.js";

export const BOOT_LINE = {
  STARTING: "starting",
  BUILDING: "building",
  HANDING_OFF: "handing-off",
  READY: "ready",
  FAILED: "failed",
} as const;

export type BootLine =
  | { readonly kind: typeof BOOT_LINE.STARTING; readonly since: number }
  | { readonly kind: typeof BOOT_LINE.BUILDING; readonly since: number }
  | { readonly kind: typeof BOOT_LINE.HANDING_OFF }
  | { readonly kind: typeof BOOT_LINE.READY; readonly byReader: boolean }
  | { readonly kind: typeof BOOT_LINE.FAILED; readonly failure: BootFailure | undefined };

export interface FirstHeld {
  readonly byReader: boolean;
}

export function bootLineOf(
  boot: AgentBoot | undefined,
  held: FirstHeld | undefined,
): BootLine | undefined {
  if (boot === undefined) return undefined;

  switch (boot.phase) {
    case BOOT_PHASE.STARTING:
      return {
        kind: boot.building === true ? BOOT_LINE.BUILDING : BOOT_LINE.STARTING,
        since: boot.since,
      };
    case BOOT_PHASE.HANDING_OFF:
      return held === undefined
        ? { kind: BOOT_LINE.HANDING_OFF }
        : { kind: BOOT_LINE.READY, byReader: held.byReader };
    case BOOT_PHASE.FAILED:
      return { kind: BOOT_LINE.FAILED, failure: boot.failure };
    case BOOT_PHASE.READY:
      return undefined;
    default:
      throw new Error(`unhandled boot phase: ${JSON.stringify(boot.phase satisfies never)}`);
  }
}

function ReadyLine({ byReader }: { byReader: boolean }): ReactNode {
  const words = bootReadyWords(!byReader);
  useAnnounceShown(ANNOUNCE.POLITE, words);

  return <Text tone={TEXT_TONE.MUTED}>{words}</Text>;
}

type StartingSaid = Omit<ComponentProps<typeof WorkingLine>, "startedAt">;

function startingSaid(
  machine: AgentMachineKind,
  host: { readonly name: string; readonly deviceId?: string | undefined } | undefined,
): StartingSaid {
  const words = bootStartingWords(machine, host?.name);

  if (machine === AGENT_MACHINE.VERCEL || host?.deviceId === undefined) return { words };

  return {
    words: BOOT_WORDS.STARTING_ON_BEFORE,
    after: <OnMachine machine={{ id: host.deviceId, name: host.name }} />,
    heard: words,
  };
}

export function AgentBootLine({
  line,
  machine,
  host,
  retry,
}: {
  line: BootLine;
  machine: AgentMachineKind;
  host: { readonly name: string; readonly deviceId?: string | undefined } | undefined;
  retry: string | undefined;
}): ReactNode {
  const { mutate: boot, isPending } = useMutation(pressMutation(ACT_KIND.AGENTS_BOOT));

  switch (line.kind) {
    case BOOT_LINE.STARTING:
      return <WorkingLine startedAt={line.since} {...startingSaid(machine, host)} />;
    case BOOT_LINE.BUILDING:
      return <WorkingLine startedAt={line.since} words={BOOT_WORDS.PREPARING} />;
    case BOOT_LINE.HANDING_OFF:
      // Note that the hand-off says what the start said, "Preparing…" in the cloud and the Mac's own name on a Mac.
      return <WorkingLine startedAt={undefined} {...startingSaid(machine, host)} />;
    case BOOT_LINE.READY:
      return <ReadyLine byReader={line.byReader} />;
    case BOOT_LINE.FAILED:
      return (
        <>
          <Text tone={TEXT_TONE.MUTED}>{bootFailedWords(line.failure)}</Text>
          {retry === undefined ? null : (
            <Button
              size={BUTTON_SIZE.COMPACT}
              variant={BUTTON_VARIANT.OUTLINE}
              icon={<RetryIcon />}
              disabled={isPending}
              onClick={() => boot({ agentId: retry })}
            >
              {BOOT_WORDS.RETRY}
            </Button>
          )}
        </>
      );
    default:
      throw new Error(`unhandled boot line: ${JSON.stringify(line satisfies never)}`);
  }
}
