import { eventIterator, type } from "@orpc/contract";
import {
  isAccountDestination,
  isLinkDestination,
  type ShownLink,
} from "@repo/features/link-grammar";
import {
  type SharePickerOffer,
  sharePickerOfferSchema,
  type VoiceCallPress,
  voiceCallPressSchema,
} from "@repo/features/voice-wire";
import { type AppCommand, isAppCommand } from "@repo/settings/shortcuts";
import { isRecord, isWireString } from "@repo/wire";
import { COMPLETION_SOUNDS, type CompletionSound } from "@repo/wire/app-settings";
import { wireResult as result, type WireGuard, type WireGuardValue } from "@repo/wire/wire-guard";
import { Schema as EffectSchema } from "effect";
import { type AppStateDelivery, isAppStateDelivery } from "../app-state.js";
import { actProcedure } from "./base.js";

export const PUSH = {
  APP_STATE: "app:state",
  MENU_COMMAND: "app:menu-command",
  SWIPE_COMMAND: "app:swipe-command",
  SHOW_LINK: "app:show-link",
  CHIME: "app:chime",
  VOICE_CALL_PRESS: "app:voice-call-press",
  SHARE_PICKER: "app:share-picker",
} as const;

export type PushName = (typeof PUSH)[keyof typeof PUSH];

export type EventPushName = Exclude<PushName, typeof PUSH.APP_STATE>;

export const PUSH_GUARD = {
  [PUSH.APP_STATE]: result<AppStateDelivery>(isAppStateDelivery),
  [PUSH.MENU_COMMAND]: result<AppCommand>(isAppCommand),
  [PUSH.SWIPE_COMMAND]: result<AppCommand>(isAppCommand),
  [PUSH.SHOW_LINK]: result<ShownLink>(
    (value) =>
      isRecord(value) &&
      ((isWireString(value.workspace) && isLinkDestination(value.place)) ||
        (value.workspace === undefined && isAccountDestination(value.place))),
  ),
  [PUSH.CHIME]: result<CompletionSound>((value) =>
    COMPLETION_SOUNDS.some((sound) => sound === value),
  ),
  [PUSH.VOICE_CALL_PRESS]: result<VoiceCallPress>(EffectSchema.is(voiceCallPressSchema)),
  [PUSH.SHARE_PICKER]: result<SharePickerOffer>(EffectSchema.is(sharePickerOfferSchema)),
} as const satisfies { readonly [Name in PushName]: WireGuard<unknown> };

export type PushPayload<Name extends PushName> = WireGuardValue<(typeof PUSH_GUARD)[Name]>;

export type PushEvent = {
  [Name in PushName]: { readonly push: Name; readonly payload: PushPayload<Name> };
}[PushName];

export const PUSH_METHOD = {
  onAppState: PUSH.APP_STATE,
  onMenuCommand: PUSH.MENU_COMMAND,
  onSwipeCommand: PUSH.SWIPE_COMMAND,
  onShowLink: PUSH.SHOW_LINK,
  onChime: PUSH.CHIME,
  onVoiceCallPress: PUSH.VOICE_CALL_PRESS,
  onSharePicker: PUSH.SHARE_PICKER,
} as const;

export type PushMethod = keyof typeof PUSH_METHOD;

export const PUSH_PROCEDURE = "pushes" as const;

export const pushesContract = {
  [PUSH_PROCEDURE]: actProcedure("Could not hear what this system says.").output(
    eventIterator(type<PushEvent>()),
  ),
};
