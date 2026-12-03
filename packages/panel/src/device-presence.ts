import { signedInAccountId } from "@repo/credentials/snapshot";
import { DEVICE_STANDING, type DeviceStanding } from "@repo/features/agent-wire";
import type { HostLine } from "@repo/features/host-live";
import { hostStanding } from "@repo/features/machines-settings-words";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { hostsQuery } from "./live-reads.js";
import { selectAccount, useAppStateSlice } from "./use-app-state.js";

export interface PresenceBook {
  readonly hosts: ReadonlyMap<string, HostLine>;
  readonly settled: boolean;
  readonly failed: boolean;
}

const NO_BOOK: PresenceBook = { hosts: new Map(), settled: false, failed: false };

const FAILED_BOOK: PresenceBook = { hosts: new Map(), settled: true, failed: true };

export function presenceStanding(
  book: PresenceBook,
  deviceId: string | undefined,
): DeviceStanding | undefined {
  if (!book.settled) return DEVICE_STANDING.CHECKING;

  if (deviceId === undefined) return undefined;
  const host = book.hosts.get(deviceId);

  if (host === undefined) return book.failed ? DEVICE_STANDING.UNKNOWN : undefined;

  return hostStanding(host, Date.now());
}

function bookOf(hosts: readonly HostLine[] | undefined, failed: boolean): PresenceBook {
  if (hosts === undefined) return failed ? FAILED_BOOK : NO_BOOK;

  return { hosts: new Map(hosts.map((host) => [host.id, host])), settled: true, failed };
}

export function useDevicePresence(drawing: boolean): PresenceBook {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const { data, isError } = useQuery(hostsQuery(drawing ? accountId : undefined));
  const hosts = data?.hosts;

  return useMemo(() => bookOf(hosts, isError), [hosts, isError]);
}
