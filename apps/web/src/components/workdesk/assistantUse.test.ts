import { Atom, AtomRegistry } from "effect/reactivity";
import { describe, expect, it } from "vite-plus/test";

import { emptyOrgSnapshot } from "../organization/orgLogic";
import {
  assistantOwnerAtom,
  findAssistantConversation,
  hasUsedAssistants,
  isAssistantTask,
} from "./assistantUse";

const bot = { id: "bot-chief", name: "星尘总管家" };
const snapshot = { ...emptyOrgSnapshot(), bots: [bot as never] };

describe("hasUsedAssistants", () => {
  it("is false for seeded assistants and ordinary conversations", () => {
    expect(hasUsedAssistants(snapshot, [{ environmentId: "a", title: "修个错别字" }], "a")).toBe(
      false,
    );
  });

  it("finds an assistant's own conversation on this computer only", () => {
    const thread = { environmentId: "a", title: bot.name };
    expect(hasUsedAssistants(snapshot, [thread], "a")).toBe(true);
    expect(hasUsedAssistants(snapshot, [thread], "b")).toBe(false);
  });

  it("counts recorded assistant work", () => {
    expect(hasUsedAssistants({ ...snapshot, workItems: [{} as never] }, [], "a")).toBe(true);
  });
});

describe("assistant conversation routing", () => {
  const task = {
    environmentId: "a",
    id: "child",
    title: bot.name,
    lineage: { relationshipToParent: "subagent" },
  };
  it("does not mistake a named subtask for a phone conversation", () => {
    expect(hasUsedAssistants(snapshot, [task], "a")).toBe(false);
  });
  it.each(["信息助手", "Research assistant", "星尘总管家", "Stardust chief"])(
    "repairs a saved task for %s",
    (title) => {
      const child = { ...task, title };
      const own = { id: "own", environmentId: "a", title };
      const saved = { environmentId: "a", threadId: child.id };
      expect(findAssistantConversation([child], title, [saved], () => true)).toBeUndefined();
      expect(findAssistantConversation([child, own], title, [saved], () => true)).toBe(own);
      expect(findAssistantConversation([child, own], title, [], () => true)).toBe(own);
      expect(findAssistantConversation([own], title, [], () => true)).toBe(own);
    },
  );
  it("keeps two assistants separate and excludes even partial assignment records from model history", () => {
    const threads = ["信息助手", "写作助手"].flatMap((title) => [
      { environmentId: "a", title, id: title + "-task", lineage: { assignedBotId: title } },
      { environmentId: "a", title, id: title },
    ]);
    expect(threads.filter((t) => !isAssistantTask(t)).map((t) => t.id)).toEqual([
      "信息助手",
      "写作助手",
    ]);
    for (const title of ["信息助手", "写作助手"]) {
      expect(findAssistantConversation(threads, title, [], () => true)?.id).toBe(title);
    }
  });
});

it("keeps the same owners through progress but removes a remembered task when it arrives", () => {
  const registry = AtomRegistry.make();
  const normal = Atom.make({ lineage: { relationshipToParent: null }, progress: 1 });
  const late = Atom.make<{ lineage: { relationshipToParent: string } } | null>(null);
  const owners = assistantOwnerAtom(
    new Map([
      ["a", "chief"],
      ["b", "research"],
    ]),
    (key) => (key === "a" ? normal : late),
  );
  const stop = registry.mount(owners);
  try {
    const initial = registry.get(owners);
    expect(initial.get("b")).toBe("research");
    registry.set(normal, { lineage: { relationshipToParent: null }, progress: 2 });
    expect(registry.get(owners)).toBe(initial);
    registry.set(late, { lineage: { relationshipToParent: "subagent" } });
    const corrected = registry.get(owners);
    expect(corrected.has("b")).toBe(false);
    expect(corrected.get("a")).toBe("chief");
    registry.set(normal, { lineage: { relationshipToParent: null }, progress: 3 });
    expect(registry.get(owners)).toBe(corrected);
  } finally {
    stop();
    registry.dispose();
  }
});
