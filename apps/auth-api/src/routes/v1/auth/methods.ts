import { createFileRoute } from "@tanstack/solid-router";
import { json, requestSignInMethods } from "../../../server/request-auth";

export const Route = createFileRoute("/v1/auth/methods")({
  server: {
    handlers: {
      GET: () => json(requestSignInMethods()),
    },
  },
});
