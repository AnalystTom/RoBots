import { createFileRoute } from "@tanstack/solid-router";
import { Effect } from "effect";
import {
  apiError,
  hostedServerErrorResponse,
  json,
  requestHostedServerService,
  requestUser,
  runSiteCheckoutResponse,
} from "../../../../../server/request-auth";

export const Route = createFileRoute("/v2/hosting/servers/$serverId/checkout")({
  server: {
    handlers: {
      POST: ({ request, params }) =>
        runSiteCheckoutResponse(
          Effect.gen(function* () {
            const user = yield* requestUser(request);
            if (!user) return apiError(401, "unauthorized", "Sign in is required.");
            return json(
              yield* requestHostedServerService(request).checkout(user, params.serverId, {
                target: "desktop",
                origin: new URL(request.url).origin,
              }),
            );
          }),
          hostedServerErrorResponse,
        ),
    },
  },
});
