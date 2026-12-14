import type { ServerSummary } from "@openbot/contracts/ipc";
import { CHIEF_OF_STAFF_CAPABILITY } from "@openbot/contracts/team-protocol/chief-of-staff-v1";
import { serverSupportsCapability } from "../servers/server-capabilities";

export function serverHasChiefOfStaff(server: ServerSummary | undefined): server is ServerSummary {
  return server !== undefined && serverSupportsCapability(server, CHIEF_OF_STAFF_CAPABILITY);
}
