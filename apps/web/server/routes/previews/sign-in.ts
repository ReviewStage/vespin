import { resolveHostedUserId } from "@repo/service/auth/bearer";
import { previewSignInApp } from "@repo/service/previews/preview-app";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(previewSignInApp({ resolveUserId: resolveHostedUserId }));
