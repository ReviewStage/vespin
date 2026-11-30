/**
 * status-tone.ts -- the seven tones a status is drawn in, the one list every component that says where something stands reads, shared with `@repo/ui-native` from `@repo/features/status-tone`.
 *
 * Each tone means one thing, and its colors are set once, beside it, in
 * `tokens/status-tone.css`: whatever wears `data-tone` with one of these
 * values reads that tone's ink and tint as `--ui-tone-ink` and
 * `--ui-tone-tint`, so no component keeps a list of the palette's colors
 * of its own.
 */

export { STATUS_TONE, type StatusTone } from "@repo/features/status-tone";
