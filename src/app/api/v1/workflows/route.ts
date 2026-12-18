import { apiHandler, readJson } from "@/server/http/handler";
import { created, paginated } from "@/server/http/response";
import { definitionSchema } from "@/server/modules/workflows/workflow.schema";
import { workflowDefinitions } from "@/server/modules/workflows/workflow-definition.service";

/** Filters: q, category, status, allVersions=true (default: newest version per code). */
export const GET = apiHandler({ permission: "workflow:view" }, async ({ req }) => {
  const { data, meta } = await workflowDefinitions.list(req.nextUrl.searchParams);
  return paginated(data, meta);
});

export const POST = apiHandler({ permission: "workflow:configure" }, async ({ req, user, meta }) =>
  created(await workflowDefinitions.create(await readJson(req, definitionSchema), user, meta)),
);
