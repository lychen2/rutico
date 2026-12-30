import { EnvironmentId, RuntimeRequestId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import type { PendingUserInput } from "../../session-logic";
import { ComposerPendingUserInputPanel } from "../chat/ComposerPendingUserInputPanel";
import {
  choicesFitButtons,
  JudgmentButtons,
  JudgmentCard,
  JudgmentSuggestion,
  type JudgmentChoice,
} from "./JudgmentCard";

const choice = (id: string, label: string, recommended = false): JudgmentChoice => ({
  id,
  label,
  recommended,
});

describe("judgment card", () => {
  it("keeps long or numerous answers as rows", () => {
    expect(choicesFitButtons([choice("a", "Ship"), choice("b", "Hold")])).toBe(true);
    expect(choicesFitButtons([choice("a", "A much longer answer than a button holds")])).toBe(
      false,
    );
    expect(choicesFitButtons(["a", "b", "c", "d"].map((id) => choice(id, id)))).toBe(false);
  });

  it("puts the suggested answer last and in ink, and says nothing when none is suggested", async () => {
    await using screen = await render(
      <>
        <JudgmentCard tag="Call" title="Ship it?">
          <JudgmentSuggestion choices={[choice("yes", "Ship", true), choice("no", "Hold")]} />
          <div className="jc-acts">
            <JudgmentButtons
              choices={[choice("yes", "Ship", true), choice("no", "Hold")]}
              disabled={false}
              onChoose={() => {}}
            />
          </div>
        </JudgmentCard>
        <JudgmentSuggestion choices={[choice("x", "Left"), choice("y", "Right")]} />
      </>,
    );
    const buttons = [...screen.container.querySelectorAll(".jc-acts button")];
    expect(buttons.map((button) => button.textContent)).toEqual(["Hold", "Ship"]);
    expect(buttons.map((button) => button.hasAttribute("data-primary"))).toEqual([false, true]);
    expect(screen.container.querySelectorAll(".jc-rec")).toHaveLength(1);
  });

  it("answers on one press; a double click or a held Return answers once at most", async () => {
    const onChoose = vi.fn();
    await using _screen = await render(
      <JudgmentCard tag="Call" title="Delete the old builds?">
        <JudgmentButtons
          choices={[choice("yes", "Delete", true), choice("no", "Keep")]}
          disabled={false}
          onChoose={onChoose}
        />
      </JudgmentCard>,
    );
    // Nothing is a default: Return with the card on screen does not answer.
    await userEvent.keyboard("{Enter}");
    expect(onChoose).not.toHaveBeenCalled();
    await userEvent.dblClick(page.getByRole("button", { name: "Delete" }));
    expect(onChoose).toHaveBeenCalledTimes(1);

    // Tab to a button and Return still works, but a key held down does not repeat into it.
    const keep = page.getByRole("button", { name: "Keep" }).element() as HTMLButtonElement;
    keep.focus();
    const held = new KeyboardEvent("keydown", {
      key: "Enter",
      repeat: true,
      bubbles: true,
      cancelable: true,
    });
    keep.dispatchEvent(held);
    expect(held.defaultPrevented).toBe(true);
    await userEvent.keyboard("{Enter}");
    expect(onChoose).toHaveBeenLastCalledWith("no");
  });
});

const threadRef = { environmentId: EnvironmentId.make("env"), threadId: ThreadId.make("thread") };
const question = (
  id: string,
  options: ReadonlyArray<{ label: string; description?: string }>,
  multiSelect = false,
) => ({
  id,
  header: "Rollout",
  question: `How should ${id} ship?`,
  options: options.map((option) => ({ description: "", ...option })),
  multiSelect,
});

async function panel(questions: ReturnType<typeof question>[], questionIndex = 0) {
  const onToggleOption = vi.fn();
  const onAdvance = vi.fn();
  const prompt: PendingUserInput = {
    requestId: RuntimeRequestId.make(`ask-${questions.length}-${questionIndex}`),
    createdAt: "2026-10-31T00:00:00.000Z",
    dismissible: false,
    responseCapability: "live",
    questions,
  };
  const screen = await render(
    <ComposerPendingUserInputPanel
      pendingUserInputs={[prompt]}
      cwd={undefined}
      threadRef={threadRef}
      respondingRequestIds={[]}
      answers={{}}
      questionIndex={questionIndex}
      onToggleOption={onToggleOption}
      onAdvance={onAdvance}
      onDismiss={vi.fn()}
    />,
  );
  return { screen, onToggleOption, onAdvance };
}

const settle = () =>
  // oxlint-disable-next-line t3code/no-real-time-wait-in-tests -- outlasts the 200ms auto-advance
  new Promise((resolve) => setTimeout(resolve, 350));

describe("question above the composer", () => {
  it("offers a single short question as buttons and answers on the press", async () => {
    const { screen, onToggleOption, onAdvance } = await panel([
      question("q", [{ label: "Publish (Recommended)" }, { label: "Wait" }]),
    ]);
    await using _screen = screen;
    expect(screen.container.querySelectorAll(".jc-acts button")).toHaveLength(2);
    expect(screen.container.querySelector(".jc-rec")?.textContent).toContain("Publish");
    await userEvent.click(page.getByRole("button", { name: "Publish" }));
    // The provider still receives the option exactly as it wrote it.
    expect(onToggleOption).toHaveBeenCalledWith("q", "Publish (Recommended)");
    await settle();
    expect(onAdvance).toHaveBeenCalledTimes(1);
  });

  it("cancels pending submission on Later and ignores IME and held digits", async () => {
    const { screen, onToggleOption, onAdvance } = await panel([
      question("q", [{ label: "Publish" }, { label: "Wait" }]),
    ]);
    await using _screen = screen;
    for (const flags of [{ isComposing: true }, { repeat: true }]) {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "1", bubbles: true, ...flags }));
    }
    expect(onToggleOption).not.toHaveBeenCalled();
    screen.container.querySelector<HTMLButtonElement>("button[aria-pressed]")!.click();
    screen.container.querySelector<HTMLButtonElement>("[data-pending-user-input-toggle]")!.click();
    await settle();
    expect(onToggleOption).toHaveBeenCalledTimes(1);
    expect(onAdvance).not.toHaveBeenCalled();
  });

  it("keeps explained answers as rows with their explanations", async () => {
    const { screen } = await panel([
      question("q", [
        { label: "All", description: "Everyone at once" },
        { label: "Slow", description: "A tenth first" },
      ]),
    ]);
    await using _screen = screen;
    expect(screen.container.querySelector(".jc-acts")).toBeNull();
    expect(screen.container.querySelectorAll("[data-question-option-description]")).toHaveLength(2);
    expect(screen.container.querySelector(".jc-rec")).toBeNull();
  });

  it.each([
    { name: "a multiple choice", questions: [question("q", [{ label: "A" }], true)], index: 0 },
    {
      name: "the last of several questions",
      questions: [question("first", [{ label: "A" }]), question("last", [{ label: "B" }])],
      index: 1,
    },
  ])("leaves $name to the submit button", async ({ questions, index }) => {
    const { screen, onToggleOption, onAdvance } = await panel(questions, index);
    await using _screen = screen;
    await userEvent.click(screen.container.querySelector("button[aria-pressed]")!);
    await settle();
    expect(onToggleOption).toHaveBeenCalledTimes(1);
    expect(onAdvance).not.toHaveBeenCalled();
  });
});
