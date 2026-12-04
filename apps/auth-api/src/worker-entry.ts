import { createRouter } from "@tanstack/solid-router";
import startHandler from "@tanstack/solid-start/server-entry";
import { routeTree } from "./routeTree.gen";
import { createWorkerHandler } from "./server/worker-handler";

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

export default createWorkerHandler(startHandler.fetch, undefined, undefined, undefined, routeTemplate);
