export const MACHINE_REFUSAL_NEXT = {
  UNANSWERED:
    "They may be away, so don't treat this as a no: carry on with what you can do without it, " +
    "and try again later.",
  DECLINED: "Carry on without it, and don't send the same call again unless they ask you to.",
  SETTING: "Carry on with what you can do without it; it won't run there until they change that.",
  WITHOUT: "Carry on with what you can do without it.",
  LATER: "Carry on with what you can do without it, and try again later.",
  SHELL_UNHEARD: "It may or may not have run; check its effect before running it again.",
  ACTION_UNHEARD:
    "It may have run; read the app again with get_app_state, and try the call again if it didn't take effect.",
} as const;
