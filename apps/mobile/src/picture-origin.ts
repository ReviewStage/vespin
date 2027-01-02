import { withoutTrailingSlash } from "@repo/wire";
import { SERVICE_ORIGIN } from "./host/service-origin.js";

export const PICTURE_ORIGIN = withoutTrailingSlash(SERVICE_ORIGIN);
