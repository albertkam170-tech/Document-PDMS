import { apiHandler } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { masterDataService } from "@/server/modules/master-data/master-data.service";

export const dynamic = "force-dynamic";

export const GET = apiHandler({ permission: "lifecycle:view" }, async () => ok(await masterDataService.lifecycleStages()));
