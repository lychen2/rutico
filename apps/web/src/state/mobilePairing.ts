import type { DesktopNetworkAccessSnapshot } from "./desktopNetworkAccess";

export type MobileMode = "wifi" | "remote";
export function mobileOrigin(snapshot: DesktopNetworkAccessSnapshot, mode: MobileMode) {
  const { serverExposureState: state, advertisedEndpoints } = snapshot;
  let direct: string | null = null;
  for (const endpoint of advertisedEndpoints) {
    if (endpoint.status !== "available" || !URL.canParse(endpoint.httpBaseUrl)) continue;
    const url = new URL(endpoint.httpBaseUrl);
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) continue;
    const { hostname: host, protocol, origin } = url;
    const listening = state.mode === "network-accessible" && protocol === "http:";
    if (mode === "wifi") {
      if (
        listening &&
        endpoint.id.startsWith("desktop-lan:") &&
        endpoint.provider.id === "desktop-core" &&
        endpoint.source === "desktop-core" &&
        endpoint.reachability === "lan" &&
        state.endpointUrl &&
        URL.canParse(state.endpointUrl) &&
        new URL(state.endpointUrl).origin === origin &&
        /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host) &&
        /^\d+\.\d+\.\d+\.\d+$/.test(host)
      )
        return origin;
      continue;
    }
    if (
      endpoint.provider.id !== "tailscale" ||
      endpoint.source !== "desktop-addon" ||
      endpoint.reachability !== "private-network"
    )
      continue;
    if (
      endpoint.id.startsWith("tailscale-magicdns:") &&
      state.tailscaleServeEnabled &&
      protocol === "https:" &&
      host.endsWith(".ts.net")
    )
      return origin;
    if (
      listening &&
      endpoint.id.startsWith("tailscale-ip:") &&
      /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+$/.test(host)
    )
      direct = origin;
  }
  return direct;
}
