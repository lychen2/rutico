import type { EnvironmentId } from "@t3tools/contracts";

export interface WallArtifact {
  readonly id: string;
  readonly kind: "image" | "video" | "page" | "document";
  readonly name: string;
  readonly path: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly modifiedAt: number;
  readonly threadId: string;
}

const EMPTY: {
  readonly artifacts: readonly WallArtifact[];
  readonly loading: boolean;
  readonly error: string | null;
  readonly retry: () => void;
} = {
  artifacts: [],
  loading: false,
  error: null,
  retry: () => {},
};

export function useWallArtifacts(
  _environmentId: EnvironmentId,
  _threadId: string,
  _scope: "thread" | "project" = "thread",
  _enabled = true,
) {
  return EMPTY;
}
