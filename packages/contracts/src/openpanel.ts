export interface OpenPanelConfig {
  apiUrl: string;
  clientId: string;
}

export function readOpenPanelConfig(apiUrl: string | undefined, id: string | undefined): OpenPanelConfig | null {
  const clientId = id?.trim();
  if (!clientId || clientId.toLowerCase() === "6c989975-87ef-4f0c-857e-ab449a65b5c2") return null;
  if (!apiUrl) return null;
  let url: URL;
  try {
    url = new URL(apiUrl);
  } catch {
    return null;
  }
  const hostname = url.hostname.replace(/\.$/u, "");
  const loopback = hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
  if (
    hostname === "analytics.openbot.run" ||
    (url.protocol !== "https:" && !(loopback && url.protocol === "http:")) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    return null;
  return { apiUrl: url.href.replace(/\/+$/u, ""), clientId };
}

export function readRobotsOpenPanel(environment: Readonly<Record<string, string | undefined>>): OpenPanelConfig | null {
  return readOpenPanelConfig(environment.ROBOTS_OPENPANEL_API_URL, environment.ROBOTS_OPENPANEL_CLIENT_ID);
}

export function localOpenPanelCapture(apiUrl: string | null): OpenPanelConfig | null {
  return readOpenPanelConfig(apiUrl ?? undefined, "local-capture");
}
