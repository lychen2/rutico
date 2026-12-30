import type { OrgCardCheck, OrgResultCard, OrgWorkItem } from "@t3tools/contracts";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { CheckIcon, EyeIcon, ListChecksIcon, Undo2Icon, XIcon } from "~/components/stardust-icons";
import { useStableCallback } from "../../../hooks/useStableCallback";
import { scrollBehavior } from "../../../lib/workbenchMotion";
import { useOrgSnapshot } from "../../../state/organization";
import { LiveAssistantAvatar } from "../../workdesk/AssistantAvatar";
import { judgmentGuard } from "../../workdesk/JudgmentCard";
import { ArticlePreview } from "./ArticlePreview";
import {
  expectsPictures,
  resultShape,
  resultState,
  SQUARE_TITLE_NOTE,
  type ResultState,
} from "./resultCardModel";
import {
  patchResultEntry,
  readResultEntry,
  revealResultCard,
  takeResultCard,
  useResultCardStore,
  useResultEntry,
  type ResultAction,
  type ResultEntry,
  type ResultPreview,
} from "./resultCardStore";
import { useResultCardTransport } from "./resultCardTransport";
import "./resultCard.css";

/** A reply slower than this takes the ticks off until it lands. */
const QUIET_RECHECK_MS = 300;

/** What the server always lists, so the card holds its height before the first reply. */
const EXPECTED_CHECKS = ["文件都在", "标题在", "图和来源在", "正文没改"];
const EXPECTED_UNCHECKED = [
  "好不好看，要你来定",
  "公众号后台里的样子",
  "错别字、封面上的字、图片来源真假",
  SQUARE_TITLE_NOTE,
];

const LINES: Partial<Record<ResultState, string>> = {
  checking: "正在核对…",
  offline: "断线了，连上后会重新核对",
  unreadable: "暂时读不到结果",
  making: "正在做封面和排版",
  reviewing: "做好了，正在复核",
  redoing: "没过，正在退回重做，不用你管",
  cancelled: "这件事取消了，不用你做什么",
};

const HEADINGS: Partial<Record<ResultState, readonly [string, string]>> = {
  checking: ["正在核对…", "核对完才给结论"],
  offline: ["断线了", "连上后会重新核对，现在不用你做什么"],
  unreadable: ["暂时读不到结果", "点「再试一次」"],
  failed: ["没过", "自动改过仍没通过，说一句要怎么改"],
  unverifiable: ["无法核对", "有必查项没法检查，点「改一下」让它重新交"],
  filesChanged: ["文件变了", "之前的核对作废，点「重新核对」"],
  adoptedChanged: ["文件在采用后变了", "点「退回」后重新核对"],
  sourceChanged: ["读不到原稿", "请恢复原稿文件后重试，或跟总管家再交办一次"],
  blocked: ["卡住了", "在下面告诉总管家要不要继续"],
};

const BUSY_LABEL: Record<ResultAction, string> = {
  adopt: "正在采用…",
  undo: "正在退回…",
  revise: "正在发出…",
  redoOriginal: "正在按新原稿重做…",
  select: "正在切换…",
  recheck: "正在核对…",
};

export interface ResultCardProps {
  readonly item: OrgWorkItem;
  readonly onOpenThread?: ((threadId: string) => void) | undefined;
}

export function ResultCard({ item, onOpenThread }: ResultCardProps) {
  const itemId = item.id;
  const transport = useResultCardTransport();
  const { connected } = transport;
  const { snapshot } = useOrgSnapshot();
  const entry = useResultEntry(itemId);
  const [verified, setVerified] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const [sawLine, setSawLine] = useState(false);
  const request = useRef(0);
  const root = useRef<HTMLElement>(null);
  const reveal = useResultCardStore((state) => state.reveal === itemId);
  // Anything about the task changing on the server makes the card ask again.
  const signature = `${item.status}|${item.updatedAt}|${item.resultVersion}|${item.revisionCount ?? 0}`;

  const load = useStableCallback(async () => {
    const ticket = ++request.current;
    const slow = setTimeout(
      () => ticket === request.current && setVerified(false),
      QUIET_RECHECK_MS,
    );
    const reply = await transport.run({ itemId, action: "get", preview: true });
    if (reply.ok) await takeResultCard(reply.card);
    clearTimeout(slow);
    if (ticket !== request.current) return;
    setLoadError(reply.ok ? null : reply.message);
    setVerified(reply.ok);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the card mirrors server state: it asks on showing, on reconnect and on every change of the task
  useEffect(() => {
    if (connected) {
      void load();
      return;
    }
    request.current += 1;
    setVerified(false);
    // What the dropped link cut off is not an error to read out.
    setLoadError(null);
  }, [connected, signature, load]);

  useEffect(() => {
    const again = () => {
      if (!connected || document.visibilityState !== "visible") return;
      // Coming back: what failed a while ago is not news any more.
      if (readResultEntry(itemId).actionError) patchResultEntry(itemId, { actionError: null });
      void load();
    };
    window.addEventListener("focus", again);
    document.addEventListener("visibilitychange", again);
    return () => {
      window.removeEventListener("focus", again);
      document.removeEventListener("visibilitychange", again);
    };
  }, [connected, itemId, load]);

  useEffect(() => {
    if (!reveal) return;
    const frame = requestAnimationFrame(() => {
      const node = root.current;
      // Centred keeps the buttons clear of the composer; a very tall card starts at its top.
      node?.scrollIntoView({
        block: node.offsetHeight > window.innerHeight * 0.7 ? "start" : "center",
        behavior: scrollBehavior(),
      });
      root.current?.focus({ preventScroll: true });
      revealResultCard(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [reveal]);

  const act = useStableCallback(
    async (action: ResultAction, extra?: { text?: string; version?: number }) => {
      const { card, busy, draft } = readResultEntry(itemId);
      const hash = card?.versions.find((version) => version.version === card.version)?.hash;
      if (busy || !card || !hash) return;
      patchResultEntry(itemId, { busy: action, actionError: null, copied: false });
      const reply = await transport.run({
        itemId,
        action,
        sequence: card.sequence,
        ...(card.receipt?.currentSourceSha256
          ? { currentSourceSha256: card.receipt.currentSourceSha256 }
          : {}),
        hash,
        preview: true,
        ...extra,
      });
      if (!reply.ok) {
        patchResultEntry(itemId, { busy: null, actionError: reply.message });
        void load();
        return;
      }
      request.current += 1;
      await takeResultCard(reply.card);
      patchResultEntry(itemId, {
        busy: null,
        openCheck: null,
        draft: action === "revise" || action === "redoOriginal" ? null : draft,
      });
      setLoadError(null);
      setVerified(true);
    },
  );

  const copy = useStableCallback(() => {
    if (copying) return;
    setCopying(true);
    patchResultEntry(itemId, { actionError: null, copied: false });
    let refusal: string | null = null;
    // Read once more at the click: what gets copied is what the server holds as adopted now.
    const content = transport.run({ itemId, action: "get", preview: true }).then((reply) => {
      if (reply.ok && reply.card.status === "adopted" && reply.card.copy) return reply.card.copy;
      refusal = reply.ok ? "内容已经变了，没有复制。" : reply.message;
      throw new Error(refusal);
    });
    void (async () => {
      try {
        await transport.writeClipboard(content);
        patchResultEntry(itemId, { copied: true });
      } catch {
        patchResultEntry(itemId, { actionError: refusal ?? "没复制成，再点一次。" });
        void load();
      }
      setCopying(false);
    })();
  });

  const { card, busy } = entry;
  const state = resultState(item, card, {
    // While a press is on its way the task may move before the reply does: keep what was pressed.
    verified: verified && (busy !== null || card?.version === item.resultVersion),
    connected,
    loadFailed: loadError !== null,
  });
  const provisional = state === "checking" || state === "offline" || state === "unreadable";
  const shape = provisional
    ? resultShape(item)
    : state === "adopted"
      ? "slim"
      : LINES[state] || state === "revising"
        ? "line"
        : "full";
  if (shape === "line" && !provisional && !sawLine) setSawLine(true);
  // Pictures only ever stand beside the verdict they belong to.
  const preview =
    entry.preview && (provisional || entry.preview.hash === card?.receipt?.hash)
      ? entry.preview
      : null;
  // A changed draft already is the card's sentence; the server's refusal would only repeat it.
  const error =
    state === "offline"
      ? null
      : (loadError ?? (state === "sourceChanged" ? null : entry.actionError));
  const bot = snapshot.bots.find((candidate) => candidate.id === item.botId);
  // Older tasks may have an instruction instead of the article title.
  const title =
    preview?.title ??
    (item.title.endsWith(" · 封面和排版") ? item.title.slice(0, -" · 封面和排版".length) : "");
  const previousOriginal = !provisional && !!card?.receipt?.currentSourceSha256;
  const name = title || "公众号封面和排版";
  const frame = {
    ref: root,
    tabIndex: -1,
    "data-result-card": itemId,
    "data-state": state,
    "aria-busy": busy !== null || state === "checking",
    ...judgmentGuard,
  };

  if (shape === "line") {
    const text =
      state === "revising"
        ? `正在改第 ${card!.version} 版，改完再给你看`
        : (LINES[state] ?? "正在核对…");
    return (
      <section {...frame} className="rc-line" aria-label={`${name}：${text}`}>
        {bot ? <LiveAssistantAvatar bot={bot} size={18} /> : null}
        {title ? <span className="rc-line-title">{title}</span> : null}
        <span className="rc-line-text" role="status">
          {text}
        </span>
        {state === "unreadable" ? (
          <button type="button" className="rc-link" onClick={() => void load()}>
            再试一次
          </button>
        ) : null}
      </section>
    );
  }

  if (shape === "slim") {
    const cover = preview?.pictures.get("cover.png");
    const settled = state === "adopted";
    return (
      <section {...frame} className="rc rc-slim" aria-label={`${name}：已采用`}>
        <div className="rc-thumb">{cover ? <img src={cover.url} alt="" /> : null}</div>
        <p className="rc-slim-text" role="status">
          {error ? (
            <span className="rc-error">{error}</span>
          ) : entry.copied && settled ? (
            <span>已复制。图片可能要在公众号后台手动上传。</span>
          ) : (
            <>
              {settled ? (
                <b>
                  <CheckIcon aria-hidden />
                  已采用
                </b>
              ) : (
                <b data-muted="">{LINES[state]}</b>
              )}
              <span>{previousOriginal ? "按改动前的原稿做的，退回后可按新原稿重做" : title}</span>
            </>
          )}
        </p>
        <button type="button" className="rc-btn" disabled={!settled || copying} onClick={copy}>
          {copying ? "正在复制…" : "复制正文"}
        </button>
        <button
          type="button"
          className="rc-btn"
          disabled={!settled || busy !== null}
          onClick={() => void act("undo")}
        >
          <Undo2Icon aria-hidden />
          {busy === "undo" ? BUSY_LABEL.undo : "退回"}
        </button>
      </section>
    );
  }

  const [heading, sub] =
    state === "ready"
      ? [
          `好了${card!.version > 1 ? ` · 第 ${card!.version} 版` : ""}`,
          [
            card!.status === "undone"
              ? "已退回，随时可以再用"
              : `${card!.receipt!.checks.length} 项都过了才会出现`,
            item.revisionCount ? `自动退回过 ${item.revisionCount} 次，已改好` : "",
          ]
            .filter(Boolean)
            .join(" · "),
        ]
      : (HEADINGS[state] ?? ["正在核对…", ""]);
  const blockedReason = state === "blocked" ? item.reviewSummary?.split("\n")[0] : undefined;
  const staleFiles = state === "filesChanged" || state === "adoptedChanged";
  const showChecks = !staleFiles && state !== "sourceChanged" && state !== "blocked";
  const stage =
    showChecks &&
    (preview !== null || (provisional && !card && expectsPictures(item, snapshot.decisions)));
  const switchable =
    !provisional &&
    state !== "adoptedChanged" &&
    state !== "sourceChanged" &&
    state !== "blocked" &&
    (card?.versions.length ?? 0) > 1;
  const revisable =
    state === "ready" ||
    state === "failed" ||
    state === "unverifiable" ||
    state === "filesChanged" ||
    provisional;

  return (
    <section
      {...frame}
      className="rc rc-full"
      data-arrive={sawLine ? "" : undefined}
      aria-label={`${heading}：${name}`}
    >
      <header className="rc-head">
        <b data-tone={state === "ready" || provisional ? undefined : "attention"}>{heading}</b>
        <span role="status">{sub}</span>
        {showChecks && preview ? null : title ? (
          <span className="rc-head-title">{title}</span>
        ) : null}
        {switchable ? (
          <div className="rc-versions" role="group" aria-label="版本">
            {card!.versions.map((version) => (
              <button
                key={version.version}
                type="button"
                aria-pressed={version.version === card!.version}
                disabled={busy !== null || version.version === card!.version}
                onClick={() => void act("select", { version: version.version })}
              >
                第 {version.version} 版
              </button>
            ))}
          </div>
        ) : null}
      </header>
      {previousOriginal && revisable ? (
        <p className="rc-reason">
          按改动前的原稿做的{" "}
          <button
            type="button"
            className="rc-link"
            disabled={busy !== null}
            onClick={() => void act("redoOriginal")}
          >
            {busy === "redoOriginal" ? BUSY_LABEL.redoOriginal : "按新原稿重做"}
          </button>
        </p>
      ) : null}
      {blockedReason ? <p className="rc-reason">{blockedReason}</p> : null}
      {stage ? <Stage preview={preview} card={card} /> : null}
      {showChecks ? (
        <Checks
          card={card}
          preview={preview}
          verified={!provisional}
          open={entry.openCheck}
          onOpen={(openCheck) => patchResultEntry(itemId, { openCheck })}
        />
      ) : null}
      {error ? (
        <p className="rc-error rc-error-row" role="alert">
          {error}
        </p>
      ) : null}
      <Actions
        entry={entry}
        state={state}
        revisable={revisable}
        onDraft={(draft) => patchResultEntry(itemId, { draft, actionError: null })}
        onAct={act}
        onRetry={() => void load()}
        onOpenWork={onOpenThread && item.threadId ? () => onOpenThread(item.threadId!) : undefined}
      />
    </section>
  );
}

/** Cover, square thumbnail and the phone layout, all in boxes that are sized before they fill. */
function Stage({
  preview,
  card,
}: {
  readonly preview: ResultPreview | null;
  readonly card: OrgResultCard | null;
}) {
  const cover = preview?.pictures.get("cover.png");
  const square = preview?.pictures.get("square.png");
  const look = (card?.receipt?.checks.length ?? 4) === 4;
  return (
    <div className="rc-stage">
      <div className="rc-left">
        <div className="rc-cover">{cover ? <img src={cover.url} alt="封面" /> : null}</div>
        <div className="rc-under">
          <div className="rc-square">
            {square ? <img src={square.url} alt="列表里的方形小图" /> : null}
          </div>
          <div className="rc-caption">
            <p>列表里的方形小图</p>
            {look ? (
              <p className="rc-look">
                <EyeIcon aria-hidden />
                <span>{SQUARE_TITLE_NOTE}</span>
              </p>
            ) : null}
          </div>
        </div>
      </div>
      <div className="rc-doc" tabIndex={0} aria-label="手机上的排版，可滚动">
        {preview ? <ArticlePreview preview={preview} /> : null}
      </div>
    </div>
  );
}

function Checks({
  card,
  preview,
  verified,
  open,
  onOpen,
}: {
  readonly card: OrgResultCard | null;
  readonly preview: ResultPreview | null;
  readonly verified: boolean;
  readonly open: string | null;
  readonly onOpen: (name: string | null) => void;
}) {
  const receipt = card?.receipt ?? null;
  const checks: ReadonlyArray<Pick<OrgCardCheck, "name"> & Partial<OrgCardCheck>> =
    receipt?.checks ?? EXPECTED_CHECKS.map((name) => ({ name: name as OrgCardCheck["name"] }));
  const shown = verified ? checks.find((check) => check.name === open) : undefined;
  // The thumbnail line sits beside the thumbnail, and a check that could not run already says so
  // on its own chip.
  const unchecked = (receipt?.unchecked ?? EXPECTED_UNCHECKED).filter(
    (name) => name !== SQUARE_TITLE_NOTE && !checks.some((check) => check.name === name),
  );
  const square = preview?.pictures.get("square.png");
  return (
    <div className="rc-checks">
      <div className="rc-chips">
        <span className="rc-checks-head" title="清单是固定的，不由干活的助手自己说了算">
          <ListChecksIcon aria-hidden />
          固定清单核对
        </span>
        {checks.map((check) => {
          const status = verified ? check.status : undefined;
          return (
            <button
              key={check.name}
              type="button"
              className="rc-chip"
              data-status={status ?? "waiting"}
              aria-expanded={shown?.name === check.name}
              disabled={!status}
              onClick={() => onOpen(shown?.name === check.name ? null : check.name)}
            >
              <span className="rc-mark" aria-hidden>
                {status === "pass" ? (
                  <CheckIcon />
                ) : status === "fail" ? (
                  <XIcon />
                ) : status === "unchecked" ? (
                  "?"
                ) : (
                  <i />
                )}
              </span>
              {check.name}
              {status && status !== "pass" ? (
                <em>{status === "fail" ? "没过" : "没法查"}</em>
              ) : null}
            </button>
          );
        })}
      </div>
      {shown ? (
        <div className="rc-evidence">
          {shown.name === "小图不缺字" && square ? <img src={square.url} alt="" /> : null}
          <div>
            <p>{shown.evidence}</p>
            {shown.name === "正文没改" ? (
              <>
                {receipt!.differences.slice(0, 5).map((difference) => (
                  <p key={difference.at}>
                    第 {difference.at} 个字起：少了 {difference.removed} 个，多了 {difference.added}{" "}
                    个
                  </p>
                ))}
                <small>标点也算</small>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
      <div className="rc-unchecked">
        <span>没检查</span>
        {unchecked.map((name) => (
          <span key={name}>{name}</span>
        ))}
      </div>
    </div>
  );
}

function Actions({
  entry,
  state,
  revisable,
  onDraft,
  onAct,
  onRetry,
  onOpenWork,
}: {
  readonly entry: ResultEntry;
  readonly state: ResultState;
  readonly revisable: boolean;
  readonly onDraft: (draft: string | null) => void;
  readonly onAct: (action: ResultAction, extra?: { text?: string }) => Promise<void>;
  readonly onRetry: () => void;
  readonly onOpenWork: (() => void) | undefined;
}) {
  const { busy, draft } = entry;
  const locked = busy !== null || state === "checking" || state === "offline";
  const text = draft?.trim() ?? "";
  let buttons: ReactNode = null;
  if (draft !== null && revisable) {
    return (
      <form
        className="rc-revise"
        onSubmit={(event) => {
          event.preventDefault();
          if (text && !locked) void onAct("revise", { text });
        }}
      >
        <input
          type="text"
          ref={focusWithoutScroll}
          value={draft}
          maxLength={2000}
          readOnly={busy !== null}
          aria-label="要改什么"
          placeholder="哪里要改？说一句就行"
          onChange={(event) => onDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !event.nativeEvent.isComposing) {
              event.stopPropagation();
              onDraft(null);
            }
            // Return that only confirms an input method's candidate sends nothing.
            if (event.key === "Enter" && event.nativeEvent.isComposing) event.preventDefault();
          }}
        />
        <button
          type="button"
          className="rc-btn"
          disabled={busy !== null}
          onClick={() => onDraft(null)}
        >
          取消
        </button>
        <button type="submit" className="rc-btn" data-primary="" disabled={!text || locked}>
          {busy === "revise" ? BUSY_LABEL.revise : "开始改"}
        </button>
      </form>
    );
  }
  const edit = (primary: boolean) => (
    <button
      type="button"
      className="rc-btn"
      data-primary={primary ? "" : undefined}
      disabled={locked}
      onClick={() => onDraft("")}
    >
      改一下
    </button>
  );
  const primary = (action: ResultAction, label: string) => (
    <button
      type="button"
      className="rc-btn"
      data-primary=""
      disabled={locked}
      onClick={() => void onAct(action)}
    >
      {busy === action ? BUSY_LABEL[action] : label}
    </button>
  );
  if (state === "ready" || state === "checking" || state === "offline") {
    buttons = (
      <>
        {edit(false)}
        {primary("adopt", "就用这个")}
      </>
    );
  } else if (state === "failed" || state === "unverifiable") buttons = edit(true);
  else if (state === "filesChanged") {
    buttons = (
      <>
        {edit(false)}
        {primary("recheck", "重新核对")}
      </>
    );
  } else if (state === "adoptedChanged") buttons = primary("undo", "退回");
  else if (state === "unreadable") {
    buttons = (
      <button type="button" className="rc-btn" data-primary="" onClick={onRetry}>
        再试一次
      </button>
    );
  } else if (state === "blocked" && onOpenWork) {
    buttons = (
      <button type="button" className="rc-btn" onClick={onOpenWork}>
        看看卡在哪
      </button>
    );
  }
  return buttons ? <footer className="rc-acts">{buttons}</footer> : <div className="rc-end" />;
}

function focusWithoutScroll(node: HTMLInputElement | null) {
  node?.focus({ preventScroll: true });
}
