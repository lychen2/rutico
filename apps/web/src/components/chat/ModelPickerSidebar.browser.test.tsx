import "~/index.css";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import type { ProviderInstanceEntry } from "../../providerInstances";
import { ModelPickerSidebar } from "./ModelPickerSidebar";

function makeEntry(id: string, displayName: string): ProviderInstanceEntry {
  const instanceId = ProviderInstanceId.make(id);
  const driverKind = ProviderDriverKind.make("codex");
  return {
    instanceId,
    driverKind,
    displayName,
    accentColor: undefined,
    acpRegistryAgentId: undefined,
    acpRegistryIconUrl: undefined,
    enabled: true,
    isAvailable: true,
    status: "ready",
    snapshot: {
      instanceId,
      driver: driverKind,
      displayName,
      enabled: true,
      installed: true,
      availability: "ready",
      status: "ready",
      auth: { status: "authenticated" },
      models: [],
    },
  } as unknown as ProviderInstanceEntry;
}

it("pages overflowing horizontal provider tabs without selecting and hides controls when tabs fit", async () => {
  const entries = [
    makeEntry("account-1", "Claude account one"),
    makeEntry("account-2", "Claude account two"),
    makeEntry("account-3", "Codex account three"),
  ];
  const onSelect = vi.fn();
  const container = document.createElement("div");
  container.style.width = "260px";

  await using screen = await render(
    <ModelPickerSidebar
      selectedInstanceId="favorites"
      onSelectInstance={onSelect}
      onFocusSearch={() => {}}
      instanceEntries={entries}
      horizontal
    />,
    { container },
  );

  const left = screen.getByRole("button", { name: "Scroll tabs left" });
  const right = screen.getByRole("button", { name: "Scroll tabs right" });
  await expect.element(left).toBeDisabled();

  const viewport = container.querySelector<HTMLElement>("[data-model-picker-tab-viewport]")!;
  async function pageToEdge(button: typeof right, direction: number) {
    while (!button.element().hasAttribute("disabled")) {
      const before = viewport.scrollLeft;
      await button.click();
      await vi.waitFor(() => expect(direction * (viewport.scrollLeft - before)).toBeGreaterThan(0));
      if (
        direction > 0
          ? viewport.scrollLeft + viewport.clientWidth >= viewport.scrollWidth - 1
          : viewport.scrollLeft <= 1
      ) {
        break;
      }
    }
    await expect.element(button).toBeDisabled();
  }

  await pageToEdge(right, 1);
  const last = screen.getByRole("button", { name: "Codex account three" });
  await vi.waitFor(() => {
    expect(last.element().getBoundingClientRect().right).toBeLessThanOrEqual(
      viewport.getBoundingClientRect().right + 1,
    );
  });
  expect(onSelect).not.toHaveBeenCalled();

  await last.click();
  expect(onSelect).toHaveBeenCalledWith(entries[2]!.instanceId);

  await pageToEdge(left, -1);
  container.style.width = "850px";
  await expect.element(right).not.toBeInTheDocument();
});
