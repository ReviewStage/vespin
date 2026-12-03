// ios-place-words.ts -- what the iOS app names its places, read by the iPhone's tab bar and the iPad's sidebar alike, so the two never drift apart.

/** Each place's name as its tab and its sidebar row show it; the Inbox is the desktop's name for the same list. */
export const IOS_PLACE_WORDS = {
  HOME: "Home",
  TASKS: "Tasks",
  DMS: "DMs",
  INBOX: "Inbox",
  SEARCH: "Search",
  AUTOMATIONS: "Automations",
  CALL: "Call",
} as const;
