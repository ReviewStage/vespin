import { LIVE_POLL, LIVE_SOCKET } from "./live-wire.js";
import { escapePattern } from "./text-escape.js";

const HELD_READ = `${escapePattern(LIVE_SOCKET.READ_PREFIX)}[^?#]*\\?(?:[^#]*&)?(?:${LIVE_POLL.AFTER}|${LIVE_POLL.SYNC})=[^&#]`;

export function tracedServiceRequests(origin: string): RegExp {
  return new RegExp(`^${escapePattern(new URL(origin).origin)}(?!${HELD_READ})/api/`);
}
