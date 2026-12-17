import { createRouter } from "@tanstack/solid-router";
import startHandler from "@tanstack/solid-start/server-entry";
import "./router";
import { routeTree } from "./routeTree.gen";
import { siteResponse } from "./server/site-response";
import "./server/worker-runtime";
import { createWorkerHandler } from "./server/worker-handler";

export { AccountLive } from "./server/account-live-object";
export { ApnsProviderToken } from "./server/apns-provider-token-object";
export { HostCopySink } from "./server/host-copy-sink-object";
export { HostState } from "./server/host-state-object";
export { TruthCounterSink } from "./server/truth-counter-sink-object";

function createRouteMatcher() {
  return createRouter({ routeTree }).getMatchedRoutes;
}

let matchRoute: ReturnType<typeof createRouteMatcher> | undefined;

function routeTemplate(pathname: string): string | undefined {
  try {
    matchRoute ??= createRouteMatcher();
    const [, parameters, route] = matchRoute(pathname);
    return parameters["**"] === undefined ? route?.fullPath : undefined;
  } catch {
    return undefined;
  }
}

export default createWorkerHandler(
  (request, bindings, context) => siteResponse(request, startHandler.fetch, bindings.CF_VERSION_METADATA?.id, context),
  undefined,
  undefined,
  undefined,
  routeTemplate,
);
