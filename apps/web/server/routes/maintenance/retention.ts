import { retentionApp } from "@repo/service/maintenance/retention-app";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(retentionApp());
