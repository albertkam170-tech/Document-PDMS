import { apiHandler } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { DeliveryError, verifyEmail } from "@/server/modules/notifications/channels";

/** Connects and signs in to the SMTP server without sending anything. */
export const POST = apiHandler(
  { permission: "notification:configure", rateLimit: { name: "smtp-verify", limit: 10, windowMs: 60_000, by: "user" } },
  async () => {
    try {
      await verifyEmail();
      return ok({ ok: true, error: null });
    } catch (err) {
      return ok({ ok: false, error: err instanceof DeliveryError ? err.message : "Could not connect" });
    }
  },
);
