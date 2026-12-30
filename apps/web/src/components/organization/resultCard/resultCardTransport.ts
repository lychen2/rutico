import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { OrgResultCard, OrgResultCardInput } from "@t3tools/contracts";
import { createContext, use } from "react";

import { useStableCallback } from "../../../hooks/useStableCallback";
import { usePrimaryEnvironment } from "../../../state/environments";
import { organizationEnvironment } from "../../../state/organization";
import { useAtomCommand } from "../../../state/use-atom-command";

export type ResultReply =
  | { readonly ok: true; readonly card: OrgResultCard }
  | { readonly ok: false; readonly message: string };

export interface ResultCardTransport {
  readonly connected: boolean;
  readonly run: (input: OrgResultCardInput) => Promise<ResultReply>;
  /** Must be called inside the click; the content may arrive afterwards. */
  readonly writeClipboard: (
    content: Promise<{ readonly html: string; readonly plainText: string }>,
  ) => Promise<void>;
}

/** Component tests stand in a fake server and a fake clipboard here. */
export const ResultCardTransportContext = createContext<ResultCardTransport | null>(null);

function writeClipboard(content: Promise<{ readonly html: string; readonly plainText: string }>) {
  const blob = (type: "text/html" | "text/plain") =>
    content.then(
      (copy) => new Blob([type === "text/html" ? copy.html : copy.plainText], { type }),
    );
  return navigator.clipboard.write([
    new ClipboardItem({ "text/html": blob("text/html"), "text/plain": blob("text/plain") }),
  ]);
}

export function failureMessage(error: unknown): string {
  const failure = error as { _tag?: string; reason?: string; message?: string } | null;
  if (failure?._tag === "OrgError") {
    if (failure.reason === "storeUnavailable") return "任务记录暂时打不开，稍后再点一次。";
    if (failure.message) return failure.message;
  }
  return "没有连上 Muteki 服务，稍后再点一次。";
}

export function useResultCardTransport(): ResultCardTransport {
  const injected = use(ResultCardTransportContext);
  const environment = usePrimaryEnvironment();
  const command = useAtomCommand(organizationEnvironment.resultCard, {
    label: "org result card",
    reportFailure: false,
  });
  const run = useStableCallback(async (input: OrgResultCardInput): Promise<ResultReply> => {
    if (!environment) return { ok: false, message: "没有连上 Muteki 服务，稍后再点一次。" };
    const result = await command({ environmentId: environment.environmentId, input });
    if (result._tag === "Success") return { ok: true, card: result.value };
    return {
      ok: false,
      message: isAtomCommandInterrupted(result)
        ? "刚才那一下被打断了，再点一次。"
        : failureMessage(squashAtomCommandFailure(result)),
    };
  });
  return (
    injected ?? {
      connected: environment?.connection.phase === "connected",
      run,
      writeClipboard,
    }
  );
}
