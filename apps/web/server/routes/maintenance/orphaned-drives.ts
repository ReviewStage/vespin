import { orphanedDriveSweepApp } from "@repo/service/maintenance/orphaned-drive-sweep-app";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(orphanedDriveSweepApp());
