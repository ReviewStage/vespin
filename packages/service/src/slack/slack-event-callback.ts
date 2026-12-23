import { Schema } from "effect";

export const EventCallbackSchema = Schema.Struct({
  type: Schema.Literal("event_callback"),
  team_id: Schema.String,
  event_id: Schema.String,
  api_app_id: Schema.optionalKey(Schema.String),
  authorizations: Schema.optionalKey(
    Schema.Array(Schema.Struct({ user_id: Schema.optionalKey(Schema.String) })),
  ),
  event: Schema.Struct({
    type: Schema.String,
    channel: Schema.String,
    ts: Schema.String,
    user: Schema.optionalKey(Schema.String),
    text: Schema.optionalKey(Schema.String),
    thread_ts: Schema.optionalKey(Schema.String),
    channel_type: Schema.optionalKey(Schema.String),
    bot_id: Schema.optionalKey(Schema.String),
    app_id: Schema.optionalKey(Schema.String),
    username: Schema.optionalKey(Schema.String),
    subtype: Schema.optionalKey(Schema.String),
    message: Schema.optionalKey(
      Schema.Struct({
        ts: Schema.String,
        user: Schema.optionalKey(Schema.String),
        text: Schema.optionalKey(Schema.String),
        bot_id: Schema.optionalKey(Schema.String),
        edited: Schema.optionalKey(Schema.Struct({ ts: Schema.optionalKey(Schema.String) })),
      }),
    ),
    previous_message: Schema.optionalKey(
      Schema.Struct({ text: Schema.optionalKey(Schema.String) }),
    ),
    files: Schema.optionalKey(
      Schema.Array(
        Schema.Struct({
          name: Schema.optionalKey(Schema.String),
          mimetype: Schema.optionalKey(Schema.String),
          size: Schema.optionalKey(Schema.Number),
          url_private_download: Schema.optionalKey(Schema.String),
          thumb_1024: Schema.optionalKey(Schema.String),
          thumb_960: Schema.optionalKey(Schema.String),
          thumb_800: Schema.optionalKey(Schema.String),
          thumb_720: Schema.optionalKey(Schema.String),
          thumb_480: Schema.optionalKey(Schema.String),
          thumb_360: Schema.optionalKey(Schema.String),
        }),
      ),
    ),
  }),
});

export type EventCallback = typeof EventCallbackSchema.Type;

export type SharedFile = NonNullable<EventCallback["event"]["files"]>[number];
