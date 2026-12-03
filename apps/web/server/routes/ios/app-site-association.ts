import { appleAppSiteAssociationApp } from "@repo/service/auth/apple-app-site-association";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(appleAppSiteAssociationApp());
