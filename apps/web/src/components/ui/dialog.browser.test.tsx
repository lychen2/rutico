import { describe, expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { requestConfirmDialog, resetConfirmDialogForTests } from "~/confirmDialog";
import { act, render } from "../../../test/render";
import { ConfirmDialogHost } from "../ConfirmDialogHost";
import { Dialog, DialogPopup, DialogTitle } from "./dialog";

describe("dialog initial focus", () => {
  it.each([
    {
      label: "destructive opt-in",
      options: { variant: "destructive", initialFocus: "confirm" },
      focused: "Cancel",
      confirmed: false,
    },
    { label: "opt-in", options: { initialFocus: "confirm" }, focused: "Confirm", confirmed: true },
  ] as const)(
    "focuses $focused for a $label confirmation",
    async ({ options, focused, confirmed }) => {
      resetConfirmDialogForTests();
      await using _screen = await render(<ConfirmDialogHost />);
      let confirmation: Promise<boolean> | undefined;
      await act(() => {
        confirmation = requestConfirmDialog("Continue?", options);
      });

      await expect.element(page.getByRole("button", { name: focused, exact: true })).toHaveFocus();
      await userEvent.keyboard("{Enter}");
      await expect(confirmation).resolves.toBe(confirmed);
    },
  );

  it("tracks stacked spatial modal depth on html and clears it cleanly when dialogs close", async () => {
    delete document.documentElement.dataset.spatialModalDepth;
    const renderDialogs = (outerOpen: boolean, nestedOpen: boolean) => (
      <Dialog open={outerOpen}>
        <DialogPopup>
          <DialogTitle>Outer modal</DialogTitle>
          <Dialog open={nestedOpen}>
            <DialogPopup>
              <DialogTitle>Nested modal</DialogTitle>
            </DialogPopup>
          </Dialog>
        </DialogPopup>
      </Dialog>
    );

    await using screen = await render(renderDialogs(true, false));
    await expect.element(page.getByText("Outer modal")).toBeVisible();
    expect(document.documentElement.dataset.spatialModalDepth).toBe("1");

    await screen.rerender(renderDialogs(true, true));
    await expect.element(page.getByText("Nested modal")).toBeVisible();
    expect(document.documentElement.dataset.spatialModalDepth).toBe("2");

    await screen.rerender(renderDialogs(true, false));
    await expect.element(page.getByText("Nested modal")).not.toBeInTheDocument();
    expect(document.documentElement.dataset.spatialModalDepth).toBe("1");

    await screen.rerender(renderDialogs(false, false));
    await expect.element(page.getByText("Outer modal")).not.toBeInTheDocument();
    expect(document.documentElement.dataset.spatialModalDepth).toBeUndefined();
  });
});
