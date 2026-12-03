/**
 * draws-gaps.ts -- whether the client the host serves draws a log's gaps, so a newest page standing past what a log holds may be laid after it with the messages between as a gap rather than in its place.
 */

import { Context } from "effect";

/**
 * Whether the windows the host serves draw a chat's and a transcript's gaps
 * (`AppManagerChat.gaps`, `AppTranscript.gaps`) where they stand and read
 * them as the reader reaches them: the panel's do, so the desktop and the
 * web say so. Where none says so, a newest page standing past what a log
 * holds replaces it whole, as before gaps, so a client that draws none
 * never leaves messages unread between those it draws.
 */
export const DrawsGaps = Context.Reference<boolean>("@repo/host/DrawsGaps", {
  defaultValue: () => false,
});
