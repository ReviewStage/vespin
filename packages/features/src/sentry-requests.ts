import { LIVE_POLL, LIVE_SOCKET } from "./live-wire.js";
import { escapePattern } from "./text-escape.js";

const API_PATH = /\/api\//;

const UNHELD = `[?&]${LIVE_POLL.HOLD}=${LIVE_POLL.UNHELD}(?:[&#]|$)`;

const HELD_READ = `${escapePattern(LIVE_SOCKET.READ_PREFIX)}(?![^#]*${UNHELD})[^?#]*\\?(?:[^#]*&)?(?:${LIVE_POLL.AFTER}|${LIVE_POLL.SYNC})=[^&#]`;

export function tracedServiceRequests(origin: string): RegExp {
  return new RegExp(`^${escapePattern(new URL(origin).origin)}(?!${HELD_READ})${API_PATH.source}`);
}
