import { apiHandler, uuidParam } from "@/server/http/handler";
import { noContent } from "@/server/http/response";
import { controls } from "@/server/modules/registers/project-controls.service";

type P = { id: string; depId: string };

export const DELETE = apiHandler<P>({}, async ({ params, user, meta }) => {
  await controls.removeDependency(uuidParam(params.id), uuidParam(params.depId, "depId"), user, meta);
  return noContent();
});
