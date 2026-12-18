import { apiHandler, uuidParam } from "@/server/http/handler";
import { documentService } from "@/server/modules/documents/document.service";

type P = { id: string; versionId: string };

/** `?inline=1` previews PDFs, images and text in the browser; other types always download. */
export const GET = apiHandler<P>({ permission: "document:download" }, async ({ req, params, user, meta }) =>
  documentService.download(
    uuidParam(params.id),
    uuidParam(params.versionId, "versionId"),
    req.nextUrl.searchParams.get("inline") === "1",
    user,
    meta,
  ),
);
