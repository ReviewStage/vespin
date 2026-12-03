/**
 * manager-intro-key.ts -- the send key a Manager's kickoff goes under, kept apart from the kickoff's send so the queue's reads name it without reaching the send path.
 */

/** The key every Manager's kickoff goes under, one per conversation, so a second ask finds the first's line and sends nothing; a queue held while its first launch boots shows no line under it (`wireQueue`). */
export const MANAGER_INTRO_KEY = "manager-intro";
