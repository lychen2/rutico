import type {
  OrgCardCheck,
  OrgResultCard,
  OrgResultCardInput,
  OrgWorkItem,
} from "@t3tools/contracts";
import { page, userEvent } from "vite-plus/test/browser";
import { describe, expect, it, vi } from "vite-plus/test";

import { render } from "../../../../test/render";
import "../../../index.css";
import { useOrgSnapshotOverride } from "../../../state/organization";
import { sampleOrgSnapshot } from "../orgFixtures";
import { ResultCard } from "./ResultCard";
import { resetResultCards } from "./resultCardStore";
import {
  ResultCardTransportContext,
  type ResultCardTransport,
  type ResultReply,
} from "./resultCardTransport";

// Reusing both filenames across revisions must not reuse the previous preview bytes.
async function checkPictures(node: () => HTMLElement, version: number, adopted = false) {
  const selectors = adopted ? [".rc-thumb"] : [".rc-cover", ".rc-square", ".rc-phone"];
  for (const selector of selectors) {
    await vi.waitFor(async () => {
      const image = node().querySelector<HTMLImageElement>(selector + " img")!;
      await image.decode();
      const context = document.createElement("canvas").getContext("2d")!;
      context.drawImage(image, 0, 0, 1, 1);
      expect([...context.getImageData(0, 0, 1, 1).data]).toEqual([
        version * 60,
        selector === ".rc-square" ? 160 : 100,
        143,
        255,
      ]);
    });
  }
}

function png(width: number, height: number, version = 1) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const paint = canvas.getContext("2d")!;
  paint.fillStyle = `rgb(${version * 60}, ${width === height ? 160 : 100}, 143)`;
  paint.fillRect(0, 0, width, height);
  return canvas.toDataURL("image/png").split(",")[1]!;
}

const NAMES = ["文件都在", "标题在", "图和来源在", "正文没改"] as const;
const checks = (failed?: OrgCardCheck["name"]): OrgCardCheck[] =>
  NAMES.map((name) => ({
    name,
    status: name === failed ? "fail" : "pass",
    evidence: name === "正文没改" ? "8 字，0 处不同（含标点）" : `${name} 的依据`,
    hash: "h1",
  }));

const UNCHECKED = [
  "好不好看，要你来定",
  "公众号后台里的样子",
  "错别字、封面上的字、图片来源真假",
  "小图里的标题全不全，要你看一眼",
];

function card(status: OrgResultCard["status"], extra: Partial<OrgResultCard> = {}): OrgResultCard {
  const version = extra.version ?? 1;
  const hash = `h${version}`;
  const working = status === "working";
  return {
    itemId: "article-1",
    version,
    sequence: 1,
    status,
    adoptedHash: status === "adopted" ? hash : null,
    versions: working ? [] : [{ version, hash, reviewed: true }],
    receipt: working
      ? null
      : {
          hash,
          revision: "r",
          files: [],
          checks: checks(),
          unchecked: UNCHECKED,
          differences: [],
        },
    ...(working
      ? {}
      : {
          copy: {
            html: "<section><h1>下雨天</h1></section>",
            plainText: "下雨天\n\n雨停了，去散步。",
            layoutVersion: "wechat-v1",
          },
          preview: {
            title: "下雨天",
            body: "雨停了，去散步。",
            layout: [
              { kind: "open", value: "article" },
              { kind: "open", value: "h1" },
              { kind: "text", value: "下雨天" },
              { kind: "close", value: "h1" },
              { kind: "image", value: "cover.png" },
              { kind: "open", value: "p" },
              { kind: "text", value: `雨停了，去散步。<img src=x onerror=alert(${version})>` },
              { kind: "close", value: "p" },
              { kind: "open", value: "iframe" },
              { kind: "text", value: "标签不认识就只留文字" },
              { kind: "close", value: "iframe" },
              { kind: "close", value: "article" },
            ],
            images: [
              { name: "cover.png", pngBase64: png(900, 383, version) },
              { name: "square.png", pngBase64: png(383, 383, version) },
            ],
          },
        }),
    ...extra,
  };
}

const item = (patch: Partial<OrgWorkItem> = {}): OrgWorkItem =>
  ({
    ...sampleOrgSnapshot().workItems[0]!,
    id: "article-1",
    title: "下雨天",
    resultVersion: 1,
    originThreadId: "chief",
    threadId: "worker",
    status: "running",
    revisionCount: 0,
    updatedAt: "2026-12-26T10:00:00.000Z",
    ...patch,
  }) as OrgWorkItem;

/** A stand-in server and clipboard. Nothing here reaches the system clipboard. */
function harness() {
  let current = card("working");
  let task = item();
  let connected = true;
  let failure: string | null = null;
  let hold: Promise<void> | null = null;
  const sent: OrgResultCardInput[] = [];
  const clipboard: Array<{ html: string; plainText: string }> = [];
  const versions = () => current.versions;
  let bare = false;
  const reply = async (input: OrgResultCardInput): Promise<ResultReply> => {
    sent.push(input);
    if (hold) await hold;
    if (input.action !== "get") {
      if (failure) return { ok: false, message: failure };
      const seq = current.sequence + 1;
      const known = versions();
      if (input.action === "adopt") set("adopted", { sequence: seq, version: current.version, versions: known }, { status: "done" });
      else if (input.action === "undo") set("undone", { sequence: seq, version: current.version, versions: known }, { status: "waiting_user" });
      else if (input.action === "revise" || input.action === "redoOriginal") {
        set("working", { sequence: seq, version: 2, versions: known }, { status: "running" });
      } else if (input.action === "select") {
        set(
          "ready",
          { sequence: seq, version: input.version!, versions: known },
          { status: "waiting_user" },
        );
      }
    }
    const { preview: _preview, copy: _copy, ...verdict } = current;
    return { ok: true, card: bare ? verdict : current };
  };
  let publish = () => {};
  function set(
    status: OrgResultCard["status"],
    extra: Partial<OrgResultCard> = {},
    task_: Partial<OrgWorkItem> = {},
  ) {
    current = card(status, { sequence: current.sequence + 1, ...extra });
    task = item({ ...task_, resultVersion: current.version, updatedAt: `${current.sequence}-${status}-${current.version}` });
    publish();
  }
  const transport = (): ResultCardTransport => ({
    connected,
    run: reply,
    writeClipboard: async (content) => {
      clipboard.push(await content);
    },
  });
  return {
    sent,
    clipboard,
    set,
    transport,
    task: () => task,
    onPublish: (next: () => void) => (publish = next),
    disconnect() {
      connected = false;
      publish();
    },
    reconnect() {
      connected = true;
      publish();
    },
    fail: (message: string | null) => (failure = message),
    withoutPictures: () => (bare = true),
    holdReplies() {
      let release = () => {};
      hold = new Promise<void>((resolve) => (release = resolve));
      return () => {
        hold = null;
        release();
      };
    },
  };
}

async function mount(server: ReturnType<typeof harness>, width = 760) {
  await page.viewport(1100, 900);
  resetResultCards();
  const snapshot = sampleOrgSnapshot();
  useOrgSnapshotOverride.setState({
    snapshot: {
      ...snapshot,
      decisions: [
        ...snapshot.decisions,
        {
          ...snapshot.decisions[0]!,
          id: "org-accept:run",
          workItemId: "article-1",
          options: [{ id: "accept", label: "验收通过", impact: null }],
        },
      ],
    },
  });
  const view = () => (
    <ResultCardTransportContext value={server.transport()}>
      <div style={{ width }}>
        <ResultCard item={server.task()} />
      </div>
    </ResultCardTransportContext>
  );
  const screen = await render(view());
  server.onPublish(() => void screen.rerender(view()));
  const node = () => screen.container.querySelector<HTMLElement>("[data-result-card]")!;
  return { screen, node };
}

const state = (node: () => HTMLElement, value: string) =>
  vi.waitFor(() => expect(node().dataset.state).toBe(value), { timeout: 4000 });
const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });

describe("result card", () => {
  it("labels a frozen original without hiding adoption, and binds rebuild to the observed source", async () => {
    const server=harness();
    server.set("ready",{receipt:{...card("ready").receipt!,sourceChanged:true,currentSourceSha256:"new"}},{status:"waiting_user"});
    const {screen,node}=await mount(server);
    await using _screen=screen;
    await state(node,"ready");
    expect(node().textContent).toContain("按改动前的原稿做的");
    expect(node().textContent).toContain("就用这个");
    expect(node().textContent).toContain("错别字、封面上的字、图片来源真假");
    await userEvent.click(button("按新原稿重做"));
    await state(node,"revising");
    expect(server.sent.find(x=>x.action==="redoOriginal")).toMatchObject({currentSourceSha256:"new",hash:"h1"});
  });

  it("walks a task from asked, through a silent rework, to adopted, copied, undone and revised", async () => {
    const server = harness();
    const { screen, node } = await mount(server);
    await using _screen = screen;

    await state(node, "making");
    expect(node().textContent).toContain("正在做封面和排版");
    expect(node().textContent).not.toContain("好了");

    server.set("working", {}, { status: "running", revisionCount: 1 });
    await state(node, "redoing");
    expect(node().textContent).toContain("没过，正在退回重做");

    server.set("ready", {}, { status: "waiting_user", revisionCount: 1 });
    await state(node, "ready");
    expect(node().textContent).toContain("好了");
    expect(node().textContent).toContain("4 项都过了才会出现");
    expect(node().textContent).toContain("自动退回过 1 次，已改好");
    await checkPictures(node, 1);
    expect(node().textContent).toContain("小图里的标题全不全，要你看一眼");
    expect(node().querySelectorAll('[data-status="pass"]')).toHaveLength(4);
    // Draft markup stays text; nothing is parsed or embedded.
    expect(node().querySelector("iframe")).toBeNull();
    expect(node().querySelector(".rc-phone img[src='x']")).toBeNull();
    expect(node().querySelector(".rc-phone")!.textContent).toContain("<img src=x onerror=alert(1)>");
    expect(node().querySelector<HTMLImageElement>(".rc-cover img")!.width).toBeGreaterThan(300);

    await userEvent.click(button("正文没改"));
    expect(node().querySelector(".rc-evidence")!.textContent).toContain("8 字，0 处不同");

    await userEvent.click(button("就用这个"));
    await state(node, "adopted");
    expect(node().textContent).toContain("已采用");
    await checkPictures(node, 1, true);
    expect(node().getBoundingClientRect().height).toBeLessThan(60);
    expect(server.sent.filter((input) => input.action === "adopt")).toEqual([
      { itemId: "article-1", action: "adopt", sequence: 3, hash: "h1", preview: true },
    ]);
    expect(server.clipboard).toHaveLength(0);

    await userEvent.click(button("复制正文"));
    await vi.waitFor(() => expect(node().textContent).toContain("图片可能要在公众号后台手动上传"));
    expect(server.clipboard).toEqual([
      {
        html: "<section><h1>下雨天</h1></section>",
        plainText: "下雨天\n\n雨停了，去散步。",
        layoutVersion: "wechat-v1",
      },
    ]);

    await userEvent.click(button("退回"));
    await state(node, "ready");
    expect(node().textContent).toContain("已退回，随时可以再用");
    await checkPictures(node, 1);

    await userEvent.click(button("改一下"));
    await userEvent.fill(page.getByRole("textbox", { name: "要改什么" }), "标题再大一点");
    await userEvent.keyboard("{Enter}");
    await state(node, "revising");
    expect(node().textContent).toContain("正在改第 2 版");
    expect(server.sent.at(-2) ?? server.sent.at(-1)).toMatchObject({ itemId: "article-1" });
    expect(server.sent.find((input) => input.action === "revise")?.text).toBe("标题再大一点");

    server.set(
      "ready",
      {
        version: 2,
        versions: [
          { version: 1, hash: "h1", reviewed: true },
          { version: 2, hash: "h2", reviewed: true },
        ],
      },
      { status: "waiting_user" },
    );
    await state(node, "ready");
    expect(node().textContent).toContain("好了 · 第 2 版");
    await checkPictures(node, 2);

    await userEvent.click(button("第 1 版"));
    await vi.waitFor(() => expect(node().querySelector(".rc-head b")!.textContent).toBe("好了"));
    expect(server.sent.find((input) => input.action === "select")).toMatchObject({
      version: 1,
      hash: "h2",
    });
    await checkPictures(node, 1);
    await userEvent.click(button("第 2 版"));
    await checkPictures(node, 2);
    await userEvent.click(button("就用这个"));
    await state(node, "adopted");
    await checkPictures(node, 2, true);
    await userEvent.click(button("退回"));
    await state(node, "ready");
    await checkPictures(node, 2);
  });

  it("answers one press once, and neither a double click nor a held Return answers again", async () => {
    const server = harness();
    server.set("ready", {}, { status: "waiting_user" });
    const { screen, node } = await mount(server);
    await using _screen = screen;
    await state(node, "ready");
    const release = server.holdReplies();
    const adopt = () =>
      [...node().querySelectorAll("button")].find((b) => b.textContent === "就用这个")!;
    const pressed = adopt();
    pressed.focus();
    await userEvent.keyboard("{Enter>}");
    const repeat = new KeyboardEvent("keydown", {
      key: "Enter",
      repeat: true,
      bubbles: true,
      cancelable: true,
    });
    pressed.dispatchEvent(repeat);
    expect(repeat.defaultPrevented).toBe(true);
    await userEvent.keyboard("{/Enter}");
    // Feedback is immediate and the buttons lock while the server is working.
    await vi.waitFor(() => expect(node().textContent).toContain("正在采用…"), { timeout: 100 });
    expect([...node().querySelectorAll<HTMLButtonElement>(".rc-acts button")].every((b) => b.disabled)).toBe(
      true,
    );
    release();
    await state(node, "adopted");
    const undo = [...node().querySelectorAll("button")].find((b) => b.textContent === "退回")!;
    undo.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 2 }));
    expect(server.sent.filter((input) => input.action !== "get")).toHaveLength(1);
  });

  it("never says 好了 while offline, unverified, failed or stale, and says what to do", async () => {
    const server = harness();
    server.set("ready", {}, { status: "waiting_user" });
    const { screen, node } = await mount(server);
    await using _screen = screen;
    await state(node, "ready");

    server.fail("刚才那一下被打断了，再点一次。");
    await userEvent.click(button("就用这个"));
    await vi.waitFor(() => expect(node().querySelector('[role="alert"]')).not.toBeNull());
    server.fail(null);
    server.disconnect();
    await state(node, "offline");
    expect(node().querySelector('[role="alert"]')).toBeNull();
    expect(node().textContent).toContain("连上后会重新核对");
    expect(node().textContent).not.toContain("好了");
    expect(node().querySelector('[data-status="pass"]')).toBeNull();
    expect(node().querySelector(".rc-cover img")).not.toBeNull();

    const gets = server.sent.length;
    server.reconnect();
    await state(node, "ready");
    expect(server.sent.length).toBeGreaterThan(gets);

    const onFocus = server.sent.length;
    window.dispatchEvent(new Event("focus"));
    await vi.waitFor(() => expect(server.sent.length).toBeGreaterThan(onFocus));

    for (const [status, extra, task, name, words] of [
      ["failed", { receipt: { hash: "h1", revision: "r", files: [], checks: checks("正文没改"), unchecked: UNCHECKED, differences: [{ at: 4, removed: 1, added: 0 }] } }, { status: "waiting_user" }, "failed", "说一句要怎么改"],
      ["unchecked", {}, { status: "waiting_user" }, "unverifiable", "有必查项没法检查"],
      ["stale", { receipt: null }, { status: "waiting_user" }, "filesChanged", "重新核对"],
      ["stale", { receipt: { hash: "h1", revision: "r", files: [], checks: checks(), unchecked: [], differences: [], sourceChanged: true } }, { status: "waiting_user" }, "sourceChanged", "跟总管家再交办一次"],
      ["blocked", {}, { status: "blocked", reviewSummary: "指定模型暂时没有额度。" }, "blocked", "指定模型暂时没有额度"],
      ["blocked", {}, { status: "cancelled" }, "cancelled", "取消了"],
    ] as const) {
      server.set(status, extra as Partial<OrgResultCard>, task as Partial<OrgWorkItem>);
      await state(node, name);
      expect(node().textContent).toContain(words);
      expect(node().textContent).not.toContain("好了");
      expect(node().textContent).not.toContain("就用这个");
    }
  });

  it("shows the server's reason when an action fails, and offers a retry when it cannot read", async () => {
    const server = harness();
    server.set("ready", {}, { status: "waiting_user" });
    const { screen, node } = await mount(server);
    await using _screen = screen;
    await state(node, "ready");
    server.fail("原稿已更改或无法读取，请核对后重新交办。");
    await userEvent.click(button("就用这个"));
    await vi.waitFor(() =>
      expect(node().querySelector('[role="alert"]')?.textContent).toContain("原稿已更改或无法读取"),
    );
    await state(node, "ready");
  });

  it("draws no empty picture boxes for a task that never passed", async () => {
    const server = harness();
    // The server sends no pictures when a required check could not run.
    server.set("unchecked", {}, { status: "waiting_user" });
    server.withoutPictures();
    const { screen, node } = await mount(server);
    await using _screen = screen;
    await state(node, "unverifiable");
    expect(node().querySelector(".rc-stage")).toBeNull();
    server.disconnect();
    await state(node, "offline");
    expect(node().querySelector(".rc-stage")).toBeNull();
  });

  it("holds the same height before and after the first reply", async () => {
    for (const width of [760, 420]) {
      const server = harness();
      server.set("ready", {}, { status: "waiting_user" });
      const release = server.holdReplies();
      const { screen, node } = await mount(server, width);
      await state(node, "checking");
      expect(node().textContent).not.toContain("好了");
      const before = node().getBoundingClientRect().height;
      release();
      await state(node, "ready");
      expect(Math.abs(node().getBoundingClientRect().height - before)).toBeLessThan(48);
      expect(node().scrollWidth).toBeLessThanOrEqual(node().clientWidth);
      await screen.unmount();
    }
  });
});
