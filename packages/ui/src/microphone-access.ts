/**
 * microphone-access.ts -- what the controls that need the microphone say when it cannot be used.
 */

/** Why a dictated clip or a call cannot run: it runs on the account's own OpenAI API key, kept under Codex in Settings, and none is saved. A Codex plan pays for no clip or call, so the words name the API key. */
export const OPENAI_KEY_MISSING_NOTE = "Add an OpenAI API key in Settings";
