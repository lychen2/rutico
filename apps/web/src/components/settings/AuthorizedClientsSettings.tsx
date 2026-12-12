import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { m as resolveMessage } from "~/i18n/messages";
import { managedCapabilityDenial } from "@t3tools/client-runtime/contract-labels";
import { AUTH_SCOPE_OPTIONS as PAIRING_SCOPE_OPTIONS } from "@t3tools/shared/authScopeOptions";
import { CheckIcon, ChevronDownIcon, PlugIcon, PlusIcon, QrCodeIcon } from "lucide-react";
import { type ReactNode, memo, useId, useRef, useState } from "react";
import { msg, T, useGT, useMessages, plural, part, type Msg } from "gt-react";
import {
  AuthAccessWriteScope,
  AuthDiagnosticsReadScope,
  AuthOrchestrationReadScope,
  AuthFilesystemReadScope,
  AuthRelayConfigureScope,
  AuthStandardClientScopes,
  AuthTerminalOperateScope,
  AuthTerminalReadScope,
  type AuthClientMetadata,
  type AuthEnvironmentScope,
  type AuthGrantScope,
  type AuthPairingCredentialResult,
  type AdvertisedEndpoint,
  type EnvironmentId,
} from "@t3tools/contracts";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";

import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { formatElapsedDurationLabel, formatExpiresInLabel } from "../../timestampFormat";
import { buildPairingAppLink, buildRuticoPairingAppLink } from "@t3tools/shared/remote";
import { resolveDesktopPairingUrl, resolveHostedPairingUrl } from "./pairingUrls";
import {
  canRevokeOtherClients,
  isQrShareableEndpoint,
  selectQrEndpointOption,
  togglePairingScopeSelection,
} from "./ConnectionsSettings.logic";
import { useNowSecond } from "../../hooks/useNowSecond";
import { Input } from "../ui/input";
import { Checkbox } from "../ui/checkbox";
import {
  Dialog,
  DialogFooter,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { QRCodeSvg } from "../ui/qr-code";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";
import {
  type ServerClientSessionRecord,
  type ServerPairingLinkRecord,
} from "~/environments/primary";
import { authEnvironment } from "~/state/auth";
import { readEnvironmentScope } from "~/state/session";
import { useManagedPolicy, usePrimaryManagedPolicy } from "~/state/managedPolicy";
import { useAtomCommand } from "~/state/use-atom-command";
import { ManagedControl } from "../ManagedPolicy";
import { openUseInAnotherApp } from "../mcp/useInAnotherAppDialogStore";
import { ConnectionStatusDot } from "../ConnectionStatusDot";
import { ITEM_ROW_CLASSNAME, ITEM_ROW_INNER_CLASSNAME } from "./itemRows";
import {
  formatAccessTimestamp,
  selectPairingEndpoint,
  isTailscaleHttpsEndpoint,
  endpointDefaultPreferenceKey,
  resolveAdvertisedEndpointPairingUrl,
  resolveCurrentOriginPairingUrl,
  isHostedAppPairingUrl,
  endpointShareHint,
} from "./ConnectionsSettings.logic";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import "~/styles/pairing-motion.css";

const QR_EXPIRY_URGENT_MS = 30_000;
const QR_RING_BOX_SIZE = 204;
const QR_RING_INSET = 3;
const QR_RING_SPAN = QR_RING_BOX_SIZE - QR_RING_INSET * 2;
const QR_RING_RADIUS = 18;
const QR_RING_PERIMETER =
  2 * (QR_RING_SPAN - 2 * QR_RING_RADIUS) +
  2 * (QR_RING_SPAN - 2 * QR_RING_RADIUS) +
  2 * Math.PI * QR_RING_RADIUS;

function PairingQrExpiryPlate({
  value,
  createdAt,
  expiresAt,
  nowMs,
  title,
}: {
  readonly value: string;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly nowMs: number;
  readonly title: string;
}) {
  const gt = useGT();
  const m = useMessages();
  const createdAtMs = Date.parse(createdAt);
  const expiresAtMs = Date.parse(expiresAt);
  const totalMs =
    Number.isFinite(createdAtMs) && Number.isFinite(expiresAtMs) && expiresAtMs > createdAtMs
      ? expiresAtMs - createdAtMs
      : 600_000;
  const remainingMs = Number.isFinite(expiresAtMs) ? Math.max(0, expiresAtMs - nowMs) : totalMs;
  const progress = Math.max(0, Math.min(1, remainingMs / totalMs));
  const isUrgent = remainingMs > 0 && remainingMs <= QR_EXPIRY_URGENT_MS;
  const remainingSeconds = Math.max(1, Math.ceil(remainingMs / 1000));
  const dashOffset = QR_RING_PERIMETER * (1 - progress);

  return (
    <div
      data-slot="pairing-qr-stage"
      data-urgent={isUrgent ? "true" : "false"}
      className="flex w-fit shrink-0 flex-col items-center gap-2 self-center sm:self-start"
    >
      <div className="relative flex size-[204px] items-center justify-center">
        <svg
          aria-hidden="true"
          viewBox={`0 0 ${QR_RING_BOX_SIZE} ${QR_RING_BOX_SIZE}`}
          className="pointer-events-none absolute inset-0 size-full"
        >
          <rect
            x={QR_RING_INSET}
            y={QR_RING_INSET}
            width={QR_RING_SPAN}
            height={QR_RING_SPAN}
            rx={QR_RING_RADIUS}
            ry={QR_RING_RADIUS}
            fill="none"
            className="stroke-border/55"
            strokeWidth={2.5}
          />
          <rect
            data-slot="pairing-expiry-ring-arc"
            data-urgent={isUrgent ? "true" : "false"}
            x={QR_RING_INSET}
            y={QR_RING_INSET}
            width={QR_RING_SPAN}
            height={QR_RING_SPAN}
            rx={QR_RING_RADIUS}
            ry={QR_RING_RADIUS}
            fill="none"
            className={cn(isUrgent ? "stroke-warning" : "stroke-primary")}
            strokeWidth={2.75}
            strokeLinecap="round"
            strokeDasharray={QR_RING_PERIMETER}
            strokeDashoffset={dashOffset}
          />
        </svg>
        <div className="rounded-xl bg-white p-2.5 shadow-xs ring-1 ring-black/6">
          <QRCodeSvg
            value={value}
            size={168}
            level="H"
            marginSize={2}
            variant="branded"
            title={title}
          />
        </div>
      </div>
      <span
        data-slot="pairing-expiry-countdown"
        data-urgent={isUrgent ? "true" : "false"}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-2xs font-medium tabular-nums transition-colors duration-200",
          isUrgent
            ? "border-warning/40 bg-warning/10 text-warning"
            : "border-border/60 bg-muted/35 text-muted-foreground",
        )}
      >
        <span
          aria-hidden="true"
          className={cn("size-1.5 rounded-full", isUrgent ? "bg-warning" : "bg-primary/75")}
        />
        {isUrgent
          ? gt`${{ seconds: remainingSeconds }}s left`
          : formatExpiresInLabel(expiresAt, nowMs, m)}
      </span>
    </div>
  );
}

function clientSessionDisplayName(clientSession: ServerClientSessionRecord): string {
  return (
    clientSession.client.label ??
    ([clientSession.client.os, clientSession.client.browser].filter(Boolean).join(" · ") ||
      clientSession.subject)
  );
}

function EmeraldPairedBloomBanner({
  clientSession,
}: {
  readonly clientSession: ServerClientSessionRecord;
}) {
  const deviceLabel = clientSessionDisplayName(clientSession);
  return (
    <div
      data-slot="pairing-emerald-bloom"
      role="status"
      aria-live="polite"
      className={cn(
        ITEM_ROW_CLASSNAME,
        "border-success/35 bg-success/[0.06] dark:bg-success/[0.1]",
      )}
    >
      <div className="flex items-center gap-3">
        <div className="relative flex size-9 shrink-0 items-center justify-center">
          <span
            aria-hidden="true"
            data-slot="pairing-emerald-bloom-ring"
            className="pointer-events-none absolute inset-0 rounded-full border-2 border-success/65"
          />
          <span
            data-slot="pairing-emerald-bloom-badge"
            className="relative flex size-8 items-center justify-center rounded-full bg-success text-white shadow-xs"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 18 18"
              className="size-4"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.4}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path data-slot="pairing-emerald-check-path" d="M4 9.5L7.5 13L14 5.5" />
            </svg>
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-foreground">
            <T>Device paired</T>
          </p>
          <p className="truncate text-xs text-muted-foreground">{deviceLabel}</p>
        </div>
      </div>
    </div>
  );
}

function AccessScopeSummary({
  scopes,
  label,
}: {
  readonly scopes: ReadonlyArray<AuthEnvironmentScope>;
  readonly label: string;
}) {
  const gt = useGT();
  const scopeCountLabel = gt`${plural(
    { count: scopes.length },
    {
      one: part`${{ count: scopes.length }} scope`,
      other: part`${{ count: scopes.length }} scopes`,
    },
  )}`;

  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={250}
        closeDelay={100}
        render={
          <button
            type="button"
            aria-label={gt`${{ label }}: show ${{ scopes: scopeCountLabel }}`}
            className="cursor-help underline decoration-border underline-offset-2 focus-visible:outline-hidden hover:text-foreground focus-visible:text-foreground"
          />
        }
      >
        {scopeCountLabel}
      </PopoverTrigger>
      <PopoverPopup
        side="top"
        align="start"
        tooltipStyle
        className="w-max max-w-80 whitespace-normal"
      >
        <p className="mb-1 font-medium">
          <T>Granted scopes</T>
        </p>
        <div className="flex flex-col gap-0.5">
          {scopes.map((scope) => (
            <code key={scope} className="font-mono text-foreground/85">
              {scope}
            </code>
          ))}
        </div>
      </PopoverPopup>
    </Popover>
  );
}

function endpointRowClassName(isAvailable: boolean) {
  return cn(
    "relative first:rounded-t-xl last:rounded-b-xl px-3 py-3 sm:px-4",
    !isAvailable && "bg-muted/15",
  );
}

type PairingLinkListRowProps = {
  pairingLink: ServerPairingLinkRecord;
  credential: string | undefined;
  defaultShareOpen: boolean;
  /** Whether this page is served by the environment the link pairs with. */
  servedByEnvironment: boolean;
  endpointUrl: string | null | undefined;
  endpoints: ReadonlyArray<AdvertisedEndpoint>;
  defaultEndpointKey: string | null;
  revokingPairingLinkId: string | null;
  onRevoke: (id: string) => void;
  canRevoke: boolean;
};

const PairingLinkListRow = memo(function PairingLinkListRow({
  pairingLink,
  credential,
  defaultShareOpen,
  servedByEnvironment,
  endpointUrl,
  endpoints,
  defaultEndpointKey,
  revokingPairingLinkId,
  onRevoke,
  canRevoke,
}: PairingLinkListRowProps) {
  const gt = useGT();
  const m = useMessages();
  const nowMs = useNowSecond();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const expiresAtMs = new Date(pairingLink.expiresAt).getTime();
  const [isRevealDialogOpen, setIsRevealDialogOpen] = useState(false);
  const [isQrPanelOpen, setIsQrPanelOpen] = useState(defaultShareOpen);
  const [qrEndpointId, setQrEndpointId] = useState<string | null>(null);
  const qrPanelId = useId();

  const currentOriginPairingUrl = credential ? resolveCurrentOriginPairingUrl(credential) : null;
  const hostedPairingUrl =
    credential && endpointUrl != null && endpointUrl !== ""
      ? resolveHostedPairingUrl(endpointUrl, credential)
      : null;
  const endpointPairingUrl = (() => {
    const endpoint = selectPairingEndpoint(endpoints, defaultEndpointKey);
    return endpoint && credential
      ? resolveAdvertisedEndpointPairingUrl(endpoint, credential)
      : null;
  })();
  const endpointCopyOptions = (() => {
    const options: Array<{
      readonly id: string;
      readonly preferenceKey: string;
      readonly label: string;
      readonly url: string;
      readonly detail: string;
      readonly qrShareable: boolean;
    }> = [];
    if (!credential) return options;
    for (const endpoint of endpoints) {
      if (endpoint.status === "unavailable") {
        continue;
      }
      const url = resolveAdvertisedEndpointPairingUrl(endpoint, credential);
      options.push({
        id: endpoint.id,
        preferenceKey: endpointDefaultPreferenceKey(endpoint),
        label: endpoint.label,
        url,
        detail: endpointShareHint(endpoint, url, m),
        qrShareable: isQrShareableEndpoint(endpoint),
      });
    }
    return options;
  })();
  const shareablePairingUrl =
    endpointPairingUrl ??
    (credential && endpointUrl != null && endpointUrl !== ""
      ? (hostedPairingUrl ?? resolveDesktopPairingUrl(endpointUrl, credential))
      : servedByEnvironment
        ? currentOriginPairingUrl
        : null);
  const [failedCopyValue, setFailedCopyValue] = useState<string | null>(null);
  const revealValue = failedCopyValue ?? shareablePairingUrl ?? credential ?? "";
  const isRevealValueUrl = revealValue !== credential;
  const isRevealValueHostedAppPairingUrl = isRevealValueUrl && isHostedAppPairingUrl(revealValue);
  const isRevealValueQrShareable =
    endpointCopyOptions.find((option) => option.url === revealValue)?.qrShareable ?? true;
  const canCopyToClipboard =
    typeof window !== "undefined" &&
    window.isSecureContext &&
    navigator.clipboard?.writeText != null;

  const [copiedValue, setCopiedValue] = useState<string | null>(null);
  const { copyToClipboard, isCopied } = useCopyToClipboard<{
    value: string;
    kind: "code" | "hosted-link" | "link";
  }>({
    onCopy: ({ value }) => setCopiedValue(value),
    onError: (error, { value, kind }) => {
      // Captured per attempt so concurrent copies cannot make the dialog
      // reveal a different value than the one that failed.
      setFailedCopyValue(value);
      setIsRevealDialogOpen(true);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: canCopyToClipboard
            ? kind === "hosted-link"
              ? gt`Could not copy hosted app link`
              : kind === "link"
                ? gt`Could not copy pairing URL`
                : gt`Could not copy pairing code`
            : gt`Clipboard copy unavailable`,
          description: canCopyToClipboard ? error.message : gt`Showing the full value instead.`,
        }),
      );
    },
  });

  const copyPairingValue = (value: string, kind: "code" | "hosted-link" | "link") => {
    copyToClipboard(value, { value, kind });
  };

  const copyKindForUrl = (url: string): "hosted-link" | "link" =>
    isHostedAppPairingUrl(url) ? "hosted-link" : "link";

  const handleCopyCode = () => {
    if (credential) copyPairingValue(credential, "code");
  };
  const isCodeCopied = isCopied && copiedValue === credential;

  const expiresAbsolute = formatAccessTimestamp(pairingLink.expiresAt, timestampFormat);

  const primaryLabel = pairingLink.label ?? gt`Pairing link`;
  const selectedQrOption = selectQrEndpointOption(
    endpointCopyOptions,
    qrEndpointId,
    defaultEndpointKey,
  );
  const qrPairingUrl = selectedQrOption?.url ?? shareablePairingUrl;
  const isLinkCopied = isCopied && copiedValue === qrPairingUrl;
  const canRenderQrForSelection = selectedQrOption?.qrShareable ?? true;
  if (expiresAtMs <= nowMs) {
    return null;
  }

  return (
    <div className={ITEM_ROW_CLASSNAME}>
      <div className={ITEM_ROW_INNER_CLASSNAME}>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex min-h-5 items-center gap-1.5">
            <ConnectionStatusDot
              tooltipText={gt`Link created at ${{ time: formatAccessTimestamp(pairingLink.createdAt, timestampFormat) }}`}
              dotClassName="bg-warning"
            />
            <h3 className="text-sm font-medium text-foreground">{primaryLabel}</h3>
          </div>
          <p className="text-xs text-muted-foreground">
            <SharedTooltipTrigger render={<span />} label={expiresAbsolute}>
              {formatExpiresInLabel(pairingLink.expiresAt, nowMs, m)}
            </SharedTooltipTrigger>
            <span aria-hidden> · </span>
            <AccessScopeSummary scopes={pairingLink.scopes} label={gt`Pairing link scopes`} />
          </p>
          {!credential ? (
            <p className="text-2xs text-muted-foreground/70">
              <T>Create a new link to share from this client.</T>
            </p>
          ) : shareablePairingUrl === null ? (
            <p className="text-2xs text-muted-foreground/70">
              <T>
                Copy the token and pair from another client using this backend&apos;s reachable
                host.
              </T>
            </p>
          ) : null}
        </div>
        <div className="flex w-full shrink-0 items-center gap-2 sm:w-auto sm:justify-end">
          {shareablePairingUrl && canCopyToClipboard ? (
            <Button
              size="xs"
              variant="outline"
              aria-expanded={isQrPanelOpen}
              aria-controls={qrPanelId}
              onClick={() => setIsQrPanelOpen((open) => !open)}
            >
              <QrCodeIcon aria-hidden />
              <T>Share</T>
            </Button>
          ) : null}
          <Dialog
            open={credential !== undefined && isRevealDialogOpen}
            onOpenChange={(open) => {
              setIsRevealDialogOpen(open);
              if (!open) setFailedCopyValue(null);
            }}
          >
            {!credential ? null : canCopyToClipboard ? (
              shareablePairingUrl ? null : (
                <Button size="xs" variant="outline" onClick={handleCopyCode}>
                  {isCodeCopied ? <CheckIcon aria-hidden /> : null}
                  {isCodeCopied ? gt`Copied` : gt`Copy code`}
                </Button>
              )
            ) : (
              <DialogTrigger render={<Button size="xs" variant="outline" />}>
                {shareablePairingUrl ? gt`Show link` : gt`Show code`}
              </DialogTrigger>
            )}
            <DialogPopup className="max-w-md">
              <DialogHeader>
                <DialogTitle>
                  {isRevealValueUrl
                    ? isRevealValueHostedAppPairingUrl
                      ? gt`Hosted app pairing link`
                      : gt`Pairing link`
                    : gt`Pairing code`}
                </DialogTitle>
                <DialogDescription>
                  {isRevealValueUrl
                    ? isRevealValueHostedAppPairingUrl
                      ? gt`Clipboard copy is unavailable here. Open or manually copy this hosted app link on the device you want to connect.`
                      : gt`Clipboard copy is unavailable here. Open or manually copy this full pairing URL on the device you want to connect.`
                    : gt`Clipboard copy is unavailable here. Manually copy this code into another client.`}
                </DialogDescription>
              </DialogHeader>
              <DialogPanel>
                <Textarea
                  readOnly
                  value={revealValue}
                  rows={isRevealValueUrl ? 4 : 3}
                  onFocus={(event) => event.currentTarget.select()}
                  onClick={(event) => event.currentTarget.select()}
                />
                {isRevealValueUrl && isRevealValueQrShareable ? (
                  <div className="flex justify-center rounded-xl border border-border/60 bg-muted/30 p-4">
                    <div className="rounded-xl bg-white p-2.5 shadow-xs ring-1 ring-black/6">
                      <QRCodeSvg
                        value={revealValue}
                        size={132}
                        level="H"
                        marginSize={2}
                        variant="branded"
                        title={gt`Pairing link. Scan to open on another device`}
                      />
                    </div>
                  </div>
                ) : null}
              </DialogPanel>
              <DialogFooter variant="bare">
                <Button variant="outline" onClick={() => setIsRevealDialogOpen(false)}>
                  <T>Done</T>
                </Button>
                {canCopyToClipboard ? (
                  <Button variant="outline" onClick={handleCopyCode}>
                    {isCodeCopied ? <CheckIcon aria-hidden /> : null}
                    {isCodeCopied ? gt`Copied` : gt`Copy code`}
                  </Button>
                ) : null}
              </DialogFooter>
            </DialogPopup>
          </Dialog>
          <Button
            size="xs"
            variant="destructive-outline"
            disabled={!canRevoke || revokingPairingLinkId === pairingLink.id}
            onClick={() => void onRevoke(pairingLink.id)}
          >
            {revokingPairingLinkId === pairingLink.id ? gt`Revoking…` : gt`Revoke`}
          </Button>
        </div>
      </div>
      {isQrPanelOpen && qrPairingUrl !== null ? (
        <div
          id={qrPanelId}
          className="mt-3 flex flex-col gap-4 border-t border-border/50 pt-3 sm:flex-row sm:items-start sm:justify-between"
        >
          <div className="min-w-0 flex-1 space-y-3">
            {endpointCopyOptions.length > 1 ? (
              <div
                className="space-y-1.5"
                role="radiogroup"
                aria-label={gt`Endpoint the pairing QR code and URL use`}
              >
                <p className="text-2xs text-muted-foreground/70">
                  <T>Reach this machine via</T>
                </p>
                {endpointCopyOptions.map((option) => {
                  const isSelected = option.id === selectedQrOption?.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      className={cn(
                        "flex w-full items-baseline gap-2 rounded-lg border px-2.5 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-dashed forced-colors:focus-visible:-outline-offset-2 forced-colors:aria-checked:focus-visible:outline-4 forced-colors:aria-checked:focus-visible:outline-double forced-colors:aria-checked:focus-visible:-outline-offset-4",
                        isSelected
                          ? "border-foreground/60 bg-muted/30 forced-colors:outline-2 forced-colors:outline-solid forced-colors:-outline-offset-2"
                          : "border-border/50 hover:bg-muted/20",
                      )}
                      onClick={() => setQrEndpointId(option.id)}
                    >
                      <span
                        className={cn(
                          "text-xs font-medium",
                          isSelected ? "text-foreground" : "text-muted-foreground",
                        )}
                      >
                        {option.label}
                      </span>
                      <span className="min-w-0 truncate text-2xs text-muted-foreground/70">
                        {option.detail}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}
            <div className="flex items-center gap-2 rounded-lg border border-border/60 bg-muted/30 px-2.5 py-1.5">
              <SharedTooltipTrigger
                render={
                  <code className="min-w-0 flex-1 truncate font-mono text-2xs text-muted-foreground">
                    {qrPairingUrl}
                  </code>
                }
                label={qrPairingUrl}
              />
              <Button
                size="xs"
                variant="ghost"
                className="shrink-0"
                onClick={() => copyPairingValue(qrPairingUrl, copyKindForUrl(qrPairingUrl))}
              >
                {isLinkCopied ? <CheckIcon aria-hidden /> : null}
                {isLinkCopied ? gt`Copied` : gt`Copy link`}
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button size="xs" variant="ghost" onClick={handleCopyCode}>
                {isCodeCopied ? <CheckIcon aria-hidden /> : null}
                {isCodeCopied ? gt`Copied` : gt`Copy code only`}
              </Button>
              <Menu>
                <MenuTrigger
                  render={
                    <Button size="xs" variant="ghost">
                      <T>Copy Muteki app link</T>
                      <ChevronDownIcon className="size-3" aria-hidden="true" />
                    </Button>
                  }
                />
                <MenuPopup align="start">
                  <MenuItem
                    onClick={() =>
                      copyPairingValue(buildRuticoPairingAppLink(qrPairingUrl, "rutico"), "link")
                    }
                  >
                    <T>Muteki (Release)</T>
                  </MenuItem>
                  <MenuItem
                    onClick={() =>
                      copyPairingValue(
                        buildRuticoPairingAppLink(qrPairingUrl, "rutico-preview"),
                        "link",
                      )
                    }
                  >
                    <T>Muteki Preview / Nightly</T>
                  </MenuItem>
                  <MenuItem
                    onClick={() =>
                      copyPairingValue(
                        buildRuticoPairingAppLink(qrPairingUrl, "rutico-dev"),
                        "link",
                      )
                    }
                  >
                    <T>Muteki Dev</T>
                  </MenuItem>
                </MenuPopup>
              </Menu>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => copyPairingValue(buildPairingAppLink(qrPairingUrl), "link")}
              >
                <T>Copy T3 iPad app link</T>
              </Button>
            </div>
            <p className="text-muted-foreground text-xs">
              <T>Scan with Muteki Mobile or the official T3 Code iPad app to pair immediately.</T>
            </p>
          </div>
          {canRenderQrForSelection ? (
            <PairingQrExpiryPlate
              value={qrPairingUrl}
              createdAt={pairingLink.createdAt}
              expiresAt={pairingLink.expiresAt}
              nowMs={nowMs}
              title={gt`Pairing link. Scan to open on another device`}
            />
          ) : (
            <div className="flex size-[192px] shrink-0 items-center justify-center self-center rounded-xl border border-border/50 p-4 sm:self-start">
              <p className="text-center text-2xs text-muted-foreground/70">
                <T>
                  No QR for this endpoint. Another device scanning a loopback link would dial
                  itself; copy the URL for use on this machine instead.
                </T>
              </p>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
});

const DEVICE_TYPE_LABELS: Record<
  Exclude<AuthClientMetadata["deviceType"], "unknown">,
  string | Msg
> = {
  desktop: msg({ context: "kind of device a signed-in client runs on" })`Desktop`,
  mobile: msg({ context: "kind of device a signed-in client runs on" })`Mobile`,
  tablet: msg({ context: "kind of device a signed-in client runs on" })`Tablet`,
  bot: msg({ context: "kind of device a signed-in client runs on" })`Bot`,
};

type ConnectedClientListRowProps = {
  clientSession: ServerClientSessionRecord;
  isNewlyPaired?: boolean;
  revokingClientSessionId: string | null;
  onRevokeSession: (sessionId: ServerClientSessionRecord["sessionId"]) => void;
  canRevoke: boolean;
};

const ConnectedClientListRow = memo(function ConnectedClientListRow({
  clientSession,
  isNewlyPaired = false,
  revokingClientSessionId,
  onRevokeSession,
  canRevoke,
}: ConnectedClientListRowProps) {
  const gt = useGT();
  const m = useMessages();
  const nowMs = useNowSecond();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const isLive = clientSession.current || clientSession.connected;
  const lastConnectedAt = clientSession.lastConnectedAt;
  const statusTooltip = isLive
    ? lastConnectedAt
      ? gt`Connected for ${{ duration: formatElapsedDurationLabel(lastConnectedAt, nowMs, m) }}`
      : gt`Connected`
    : lastConnectedAt
      ? gt`Last connected at ${{ time: formatAccessTimestamp(lastConnectedAt, timestampFormat) }}`
      : gt`Not connected yet.`;
  const { deviceType } = clientSession.client;
  const deviceInfoBits = [
    deviceType !== "unknown" ? m(DEVICE_TYPE_LABELS[deviceType]) : null,
    clientSession.client.os ?? null,
    clientSession.client.browser ?? null,
    clientSession.client.ipAddress ?? null,
  ].filter((value): value is string => value !== null);
  const primaryLabel = clientSessionDisplayName(clientSession);

  return (
    <div
      data-slot="pairing-client-row"
      data-newly-paired={isNewlyPaired ? "true" : undefined}
      className={cn(
        ITEM_ROW_CLASSNAME,
        isNewlyPaired && "bg-success/[0.05] dark:bg-success/[0.08]",
      )}
    >
      <div className={ITEM_ROW_INNER_CLASSNAME}>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex min-h-5 items-center gap-1.5">
            <ConnectionStatusDot
              tooltipText={statusTooltip}
              dotClassName={isLive ? "bg-success" : "bg-muted-foreground/30"}
              pingClassName={isLive ? "bg-success/60 duration-2000" : null}
            />
            <h3 className="text-sm font-medium text-foreground">{primaryLabel}</h3>
            {isNewlyPaired ? (
              <span className="text-3xs inline-flex items-center rounded-md border border-success/35 bg-success/12 px-1.5 py-0.5 font-medium text-success">
                <T>Paired</T>
              </span>
            ) : null}
            {clientSession.current ? (
              <span className="text-3xs text-muted-foreground/80 rounded-md border border-border/50 bg-muted/50 px-1 py-0.5">
                <T>This device</T>
              </span>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">
            {deviceInfoBits.length > 0 ? (
              <>
                {deviceInfoBits.join(" · ")}
                <span aria-hidden> · </span>
              </>
            ) : null}
            <AccessScopeSummary scopes={clientSession.scopes} label={gt`Client scopes`} />
          </p>
        </div>
        <div className="flex w-full shrink-0 items-center gap-2 sm:w-auto sm:justify-end">
          {!clientSession.current ? (
            <Button
              size="xs"
              variant="destructive-outline"
              disabled={!canRevoke || revokingClientSessionId === clientSession.sessionId}
              onClick={() => void onRevokeSession(clientSession.sessionId)}
            >
              {revokingClientSessionId === clientSession.sessionId ? gt`Revoking…` : gt`Revoke`}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
});

type AuthorizedClientsHeaderActionProps = {
  environmentId: EnvironmentId;
  onPairingLinkCreated: (result: AuthPairingCredentialResult) => void;
  clientSessions: ReadonlyArray<ServerClientSessionRecord> | null;
  isRevokingOtherClients: boolean;
  onRevokeOtherClients: () => void;
  delegatableScopes: ReadonlyArray<AuthEnvironmentScope>;
};

export const AuthorizedClientsHeaderAction = memo(function AuthorizedClientsHeaderAction({
  environmentId,
  onPairingLinkCreated,
  clientSessions,
  isRevokingOtherClients,
  onRevokeOtherClients,
  delegatableScopes,
}: AuthorizedClientsHeaderActionProps) {
  const gt = useGT();
  const m = useMessages();
  const pairingDenial = managedCapabilityDenial(
    useManagedPolicy(environmentId),
    "remoteClients",
    m,
  );
  const createPairingCredential = useAtomCommand(authEnvironment.createPairingCredential, {
    reportFailure: false,
  });
  const [dialogOpen, setDialogOpen] = useState(false);
  const pairingDialogSessionRef = useRef(0);
  const [pairingLabel, setPairingLabel] = useState("");
  const [pairingScopes, setPairingScopes] = useState<ReadonlyArray<AuthGrantScope>>([
    ...AuthStandardClientScopes,
  ]);
  const selectedScopes = pairingScopes.filter((scope) => delegatableScopes.includes(scope));
  const terminalSelected = selectedScopes.includes(AuthTerminalOperateScope);
  const relayAdminSelected = selectedScopes.includes(AuthRelayConfigureScope);
  const [isCreatingPairingLink, setIsCreatingPairingLink] = useState(false);

  const handlePairingDialogOpenChange = (open: boolean) => {
    setDialogOpen(open);
    if (!open) {
      pairingDialogSessionRef.current += 1;
      setPairingLabel("");
      setPairingScopes(
        AuthStandardClientScopes.filter((scope) => delegatableScopes.includes(scope)),
      );
    }
  };

  const handleCreatePairingLink = async () => {
    if (
      selectedScopes.length === 0 ||
      !readEnvironmentScope(environmentId, AuthAccessWriteScope) ||
      !selectedScopes.every((scope) => readEnvironmentScope(environmentId, scope))
    )
      return;
    const dialogSession = pairingDialogSessionRef.current;
    setIsCreatingPairingLink(true);
    const trimmedLabel = pairingLabel.trim();
    const result = await createPairingCredential({
      environmentId,
      input: { ...(trimmedLabel ? { label: trimmedLabel } : {}), scopes: selectedScopes },
    });
    if (result._tag === "Success") {
      onPairingLinkCreated(result.value);
      if (dialogSession === pairingDialogSessionRef.current) {
        handlePairingDialogOpenChange(false);
      }
    } else if (!isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      const message =
        error instanceof Error
          ? (thrownErrorMessage(error, resolveMessage) ?? error.message)
          : gt`Failed to create pairing URL.`;
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Could not create pairing URL`,
          description: message,
        }),
      );
    }
    setIsCreatingPairingLink(false);
  };

  const togglePairingScope = (scope: AuthGrantScope, checked: boolean) => {
    setPairingScopes((current) => togglePairingScopeSelection(current, scope, checked));
  };

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <Button
        size="xs-multiline"
        className="max-w-full"
        variant="outline"
        onClick={() => openUseInAnotherApp(environmentId)}
      >
        <PlugIcon className="size-3" />
        <T>Use in another app (MCP)</T>
      </Button>
      <Button
        size="xs-multiline"
        className="max-w-full"
        variant="destructive-outline"
        disabled={isRevokingOtherClients || !canRevokeOtherClients(clientSessions)}
        onClick={() => void onRevokeOtherClients()}
      >
        {isRevokingOtherClients ? gt`Revoking…` : gt`Revoke others`}
      </Button>
      {pairingDenial !== undefined ? (
        <ManagedControl reason={pairingDenial}>
          <Button size="xs-multiline" className="max-w-full" variant="default" disabled>
            <PlusIcon className="size-3" />
            <T>Create link</T>
          </Button>
        </ManagedControl>
      ) : null}
      <Dialog
        open={dialogOpen && pairingDenial === undefined}
        onOpenChange={handlePairingDialogOpenChange}
      >
        {pairingDenial === undefined ? (
          <DialogTrigger
            render={
              <Button size="xs-multiline" className="max-w-full" variant="default">
                <PlusIcon className="size-3" />
                <T>Create link</T>
              </Button>
            }
          />
        ) : null}
        <DialogPopup className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              <T>Create pairing link</T>
            </DialogTitle>
            <DialogDescription>
              <T>
                Generate a one-time link that another device can use to pair with this backend as an
                authorized client.
              </T>
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-foreground">
                <T>Client label (optional)</T>
              </span>
              <Input
                value={pairingLabel}
                onChange={(event) => setPairingLabel(event.target.value)}
                placeholder={gt`e.g. Living room iPad`}
                disabled={isCreatingPairingLink}
                autoFocus
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                  if (event.keyCode === 229) return;
                  event.preventDefault();
                  if (selectedScopes.length > 0) void handleCreatePairingLink();
                }}
              />
            </label>
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-medium text-foreground">
                    <T>Permissions</T>
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    <T>Limit what the paired client can do.</T>
                  </p>
                </div>
                <div className="flex gap-1">
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={isCreatingPairingLink}
                    onClick={() =>
                      setPairingScopes(
                        [
                          AuthOrchestrationReadScope,
                          AuthFilesystemReadScope,
                          AuthDiagnosticsReadScope,
                          AuthTerminalReadScope,
                        ].filter((scope) => delegatableScopes.includes(scope)),
                      )
                    }
                  >
                    <T>Read only</T>
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={isCreatingPairingLink}
                    onClick={() =>
                      setPairingScopes(
                        AuthStandardClientScopes.filter((scope) =>
                          delegatableScopes.includes(scope),
                        ),
                      )
                    }
                  >
                    {gt({ context: "standard permission preset" })`Standard`}
                  </Button>
                </div>
              </div>
              <div className="divide-y divide-border/60 rounded-lg border border-input bg-muted/25">
                {PAIRING_SCOPE_OPTIONS.filter(({ scope }) => delegatableScopes.includes(scope)).map(
                  ({ scope, title, description }) => (
                    <label
                      key={scope}
                      className="flex cursor-pointer items-start gap-3 px-3 py-2.5 transition-colors hover:bg-muted/40"
                    >
                      <Checkbox
                        className="mt-0.5"
                        checked={pairingScopes.includes(scope)}
                        disabled={isCreatingPairingLink}
                        onCheckedChange={(checked) => togglePairingScope(scope, checked === true)}
                      />
                      <span className="min-w-0">
                        <span className="block text-xs font-medium text-foreground">
                          {m(title)}
                        </span>
                        <span className="block text-xs leading-snug text-muted-foreground">
                          {m(description)}
                        </span>
                        {terminalSelected && scope === AuthTerminalOperateScope ? (
                          <span className="block text-xs text-warning">
                            {gt`Terminal commands can read or change files within the server account’s permissions.`}
                          </span>
                        ) : null}
                        {relayAdminSelected && scope === AuthRelayConfigureScope ? (
                          <span className="block text-xs text-warning">
                            {gt`This client can change who can issue pairing credentials.`}
                          </span>
                        ) : null}
                      </span>
                    </label>
                  ),
                )}
              </div>
              {selectedScopes.length === 0 ? (
                <p className="text-xs text-destructive">
                  <T>Select at least one permission.</T>
                </p>
              ) : selectedScopes.includes(AuthAccessWriteScope) ? (
                <p className="text-xs text-warning">
                  <T>This client can create or revoke access for other devices.</T>
                </p>
              ) : null}
            </section>
          </DialogPanel>
          <DialogFooter variant="bare">
            <Button
              variant="outline"
              disabled={isCreatingPairingLink}
              onClick={() => setDialogOpen(false)}
            >
              <T>Cancel</T>
            </Button>
            <Button
              disabled={isCreatingPairingLink || selectedScopes.length === 0}
              onClick={() => void handleCreatePairingLink()}
            >
              {isCreatingPairingLink ? gt`Creating…` : gt`Create link`}
            </Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </div>
  );
});

type PairingClientsListProps = {
  servedByEnvironment: boolean;
  endpointUrl: string | null | undefined;
  endpoints: ReadonlyArray<AdvertisedEndpoint>;
  defaultEndpointKey: string | null;
  isLoading: boolean;
  pairingLinks: ReadonlyArray<ServerPairingLinkRecord>;
  createdPairingCredentials: ReadonlyMap<string, string>;
  sharedPairingLinkId: string | null;
  clientSessions: ReadonlyArray<ServerClientSessionRecord>;
  recentPairedSession?: ServerClientSessionRecord | null;
  newlyPairedSessionIds?: ReadonlySet<string>;
  revokingPairingLinkId: string | null;
  revokingClientSessionId: string | null;
  onRevokePairingLink: (id: string) => void;
  onRevokeClientSession: (sessionId: ServerClientSessionRecord["sessionId"]) => void;
  canRevoke: boolean;
};

export const PairingClientsList = memo(function PairingClientsList({
  servedByEnvironment,
  endpointUrl,
  endpoints,
  defaultEndpointKey,
  isLoading,
  pairingLinks,
  createdPairingCredentials,
  sharedPairingLinkId,
  clientSessions,
  recentPairedSession = null,
  newlyPairedSessionIds,
  revokingPairingLinkId,
  revokingClientSessionId,
  onRevokePairingLink,
  onRevokeClientSession,
  canRevoke,
}: PairingClientsListProps) {
  return (
    <>
      {recentPairedSession ? (
        <EmeraldPairedBloomBanner
          key={recentPairedSession.sessionId}
          clientSession={recentPairedSession}
        />
      ) : null}

      {pairingLinks.map((pairingLink) => (
        <PairingLinkListRow
          key={pairingLink.id}
          pairingLink={pairingLink}
          credential={createdPairingCredentials.get(pairingLink.id)}
          defaultShareOpen={pairingLink.id === sharedPairingLinkId}
          servedByEnvironment={servedByEnvironment}
          endpointUrl={endpointUrl}
          endpoints={endpoints}
          defaultEndpointKey={defaultEndpointKey}
          revokingPairingLinkId={revokingPairingLinkId}
          onRevoke={onRevokePairingLink}
          canRevoke={canRevoke}
        />
      ))}

      {clientSessions.map((clientSession) => (
        <ConnectedClientListRow
          key={clientSession.sessionId}
          clientSession={clientSession}
          isNewlyPaired={newlyPairedSessionIds?.has(clientSession.sessionId) ?? false}
          revokingClientSessionId={revokingClientSessionId}
          onRevokeSession={onRevokeClientSession}
          canRevoke={canRevoke}
        />
      ))}

      {recentPairedSession === null &&
      pairingLinks.length === 0 &&
      clientSessions.length === 0 &&
      !isLoading ? (
        <div className={ITEM_ROW_CLASSNAME}>
          <p className="text-xs text-muted-foreground/60">
            <T>No pairing links or client sessions.</T>
          </p>
        </div>
      ) : null}
    </>
  );
});

type AdvertisedEndpointListRowProps = {
  endpoint: AdvertisedEndpoint;
  isDefault: boolean;
  onSetDefault: (endpoint: AdvertisedEndpoint) => void;
  onSetupTailscaleServe: (endpoint: AdvertisedEndpoint) => void;
  onDisableTailscaleServe: (endpoint: AdvertisedEndpoint) => void;
  isUpdatingTailscaleServe: boolean;
};

export const AdvertisedEndpointListRow = memo(function AdvertisedEndpointListRow({
  endpoint,
  isDefault,
  onSetDefault,
  onSetupTailscaleServe,
  onDisableTailscaleServe,
  isUpdatingTailscaleServe,
}: AdvertisedEndpointListRowProps) {
  const gt = useGT();
  const isAvailable = endpoint.status === "available";
  const needsTailscaleSetup = isTailscaleHttpsEndpoint(endpoint) && endpoint.status !== "available";
  const canDisableTailscaleServe =
    isTailscaleHttpsEndpoint(endpoint) && endpoint.status === "available";
  const shouldShowEndpointUrl = !needsTailscaleSetup;
  const m = useMessages();
  const remoteDenial = managedCapabilityDenial(usePrimaryManagedPolicy(), "remoteClients", m);
  return (
    <div className={endpointRowClassName(isAvailable)}>
      {isDefault ? (
        <span className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-primary" aria-hidden />
      ) : null}
      <div className="flex min-h-7 min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
        <div className="flex min-h-7 min-w-0 flex-1 items-center gap-3">
          <h3 className="shrink-0 text-sm leading-5 font-medium text-foreground">
            {endpoint.label}
          </h3>
          {shouldShowEndpointUrl ? (
            <SharedTooltipTrigger
              render={
                <p className="min-w-0 truncate text-xs leading-5 text-muted-foreground">
                  {endpoint.httpBaseUrl}
                </p>
              }
              label={endpoint.httpBaseUrl}
            />
          ) : null}
          {!isAvailable ? (
            <span className="inline-flex h-6 shrink-0 items-center rounded-md border border-border/70 px-1.5 text-3xs text-muted-foreground">
              <T>Setup required</T>
            </span>
          ) : null}
        </div>
        <div className="ml-auto flex min-h-7 shrink-0 items-center justify-end gap-2">
          {isDefault ? (
            <span className="inline-flex h-6 items-center rounded-md border border-primary/30 bg-primary/10 px-1.5 text-3xs text-primary">
              {gt({ context: "default endpoint badge" })`Default`}
            </span>
          ) : null}
          {needsTailscaleSetup ? (
            <ManagedControl reason={remoteDenial}>
              <Button
                size="xs"
                variant="outline"
                onClick={() => onSetupTailscaleServe(endpoint)}
                disabled={isUpdatingTailscaleServe || remoteDenial !== undefined}
              >
                {isUpdatingTailscaleServe ? gt`Restarting…` : gt({ context: "verb" })`Setup`}
              </Button>
            </ManagedControl>
          ) : null}
          {canDisableTailscaleServe ? (
            <Button
              size="xs"
              variant="destructive-outline"
              onClick={() => onDisableTailscaleServe(endpoint)}
              disabled={isUpdatingTailscaleServe}
            >
              {isUpdatingTailscaleServe ? gt`Restarting…` : gt`Disable`}
            </Button>
          ) : null}
          {!needsTailscaleSetup && !isDefault ? (
            <Button size="xs" variant="outline" onClick={() => onSetDefault(endpoint)}>
              <T>Set as default</T>
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
});

export function NetworkAccessDescription({
  endpoint,
  hiddenEndpointCount,
  expanded,
  onToggleExpanded,
  fallback,
}: {
  endpoint: AdvertisedEndpoint | null;
  hiddenEndpointCount: number;
  expanded: boolean;
  onToggleExpanded: () => void;
  fallback: ReactNode;
}) {
  const gt = useGT();
  if (!endpoint) {
    return fallback;
  }

  const summary = (
    <>
      <span className="min-w-0 truncate">{endpoint.httpBaseUrl}</span>
      {hiddenEndpointCount > 0 ? (
        <span className="shrink-0 text-xs font-medium">
          {expanded ? gt`Hide` : `+${hiddenEndpointCount}`}
        </span>
      ) : null}
    </>
  );

  return (
    <span className="inline-flex min-w-0 max-w-full items-baseline gap-1">
      <span className="shrink-0">
        <T>Reachable at</T>
      </span>
      {hiddenEndpointCount > 0 ? (
        <button
          type="button"
          className="inline-flex min-w-0 max-w-full items-baseline gap-2 border-b border-dotted border-muted-foreground/60 text-left text-muted-foreground underline-offset-4 hover:border-foreground hover:text-foreground"
          onClick={onToggleExpanded}
          aria-expanded={expanded}
        >
          {summary}
        </button>
      ) : (
        <span className="inline-flex min-w-0 max-w-full items-baseline gap-2">{summary}</span>
      )}
    </span>
  );
}
