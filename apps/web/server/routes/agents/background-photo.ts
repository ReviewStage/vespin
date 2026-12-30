import { managerPhotoApp } from "@repo/service/agents/manager-photo-app";
import { resolveHostedUserId } from "@repo/service/auth/bearer";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(managerPhotoApp({ resolveUserId: resolveHostedUserId }));
