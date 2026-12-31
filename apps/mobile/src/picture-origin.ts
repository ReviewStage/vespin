import { withoutTrailingSlash } from "@repo/wire";
import { SERVICE_ORIGIN } from "./host/compose-mobile.js";

export const PICTURE_ORIGIN = withoutTrailingSlash(SERVICE_ORIGIN);
