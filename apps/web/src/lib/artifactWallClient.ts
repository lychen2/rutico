import type { EnvironmentId } from "@t3tools/contracts";

export interface McpServerSummary {
  readonly id: string;
  readonly name: string;
  readonly scope: "user" | "project";
  readonly status: "connected" | "error" | "disabled" | "pending";
  readonly agent: string;
  readonly enabled: boolean;
  readonly transport: "stdio" | "http" | "sse";
  readonly target?: string;
  readonly toolCount?: number;
  readonly description?: string;
}

export function artifactFileUrl(_environmentId: EnvironmentId, _id: string): string | null {
  return null;
}

export async function loadMcpServers(
  _environmentId: EnvironmentId,
  _signal: AbortSignal,
): Promise<McpServerSummary[]> {
  return [];
}
