// @vitest-environment node

import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { runCauseEffect } from "../backend/effect-boundary";
import { RemoteScreenGateway } from "./remote-screen-gateway";

const WAYLAND_SESSION = { DISPLAY: ":0", WAYLAND_DISPLAY: "wayland-1", XDG_SESSION_TYPE: "wayland" };
const X11_SESSION = { DISPLAY: ":0", XDG_SESSION_TYPE: "x11" };
const INSTALLED_RUNTIME = {
  sunshine: "/opt/robots/sunshine",
  moonlightWebServer: "/opt/robots/web-server",
  moonlightStreamer: "/opt/robots/streamer",
};

async function linuxSetup(
  sessionEnvironment: Readonly<Record<string, string>>,
  runtimePaths: typeof INSTALLED_RUNTIME | null,
) {
  const gateway = new RemoteScreenGateway({
    platform: "linux",
    sessionEnvironment,
    unattended: false,
    runtimePaths,
    runtimeStateDirectory: "/nonexistent/robots-remote-desktop",
    getRuntimeCredentials: () => Effect.succeed({ username: "robots", password: "linux-setup-test" }),
    getIceServers: () => Effect.succeed([]),
  });
  try {
    return await runCauseEffect(gateway.checkSetup());
  } finally {
    await runCauseEffect(gateway.stop());
  }
}

describe("RemoteScreenGateway Linux setup check", () => {
  it("reports a Wayland session as the blocking Linux check", async () => {
    const status = await linuxSetup(WAYLAND_SESSION, INSTALLED_RUNTIME);

    expect(status).toMatchObject({
      platform: "linux",
      guiSession: "blocked",
      service: "unavailable",
      message: sourceText("status.remote.setupLinuxNeedsX11"),
    });
  });

  it("reports an X11 session as ready and asks for the missing runtime", async () => {
    const status = await linuxSetup(X11_SESSION, null);

    expect(status).toMatchObject({
      platform: "linux",
      guiSession: "allowed",
      service: "unavailable",
      message: sourceText("status.remote.setupInstallHost"),
    });
  });
});
