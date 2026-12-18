import { apiHandler } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { toMeDto } from "@/server/modules/auth/auth.service";

export const dynamic = "force-dynamic";

export const GET = apiHandler({}, async ({ user }) => ok(toMeDto(user)));
