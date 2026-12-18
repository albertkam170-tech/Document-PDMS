import { apiHandler } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { masterDataService } from "@/server/modules/master-data/master-data.service";

export const dynamic = "force-dynamic";

/** People picker for any signed-in user (name, email, department only). */
export const GET = apiHandler({}, async ({ req }) => ok(await masterDataService.users(req.nextUrl.searchParams)));
