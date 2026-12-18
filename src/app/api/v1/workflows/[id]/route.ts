import { apiHandler, readJson, uuidParam } from "@/server/http/handler";
import { noContent, ok } from "@/server/http/response";
import { definitionSchema } from "@/server/modules/workflows/workflow.schema";
import { workflowDefinitions } from "@/server/modules/workflows/workflow-definition.service";

type P = { id: string };

export const GET = apiHandler<P>({ permission: "workflow:view" }, async ({ params }) => ok(await workflowDefinitions.get(uuidParam(params.id))));

/** Edits a draft in place; on an active/inactive version creates the next version as a draft (`newVersion: true`). */
export const PUT = apiHandler<P>({ permission: "workflow:configure" }, async ({ req, params, user, meta }) =>
  ok(await workflowDefinitions.update(uuidParam(params.id), await readJson(req, definitionSchema), user, meta)),
);

export const DELETE = apiHandler<P>({ permission: "workflow:configure" }, async ({ params, user, meta }) => {
  await workflowDefinitions.remove(uuidParam(params.id), user, meta);
  return noContent();
});
