import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { useComposerDraftStore } from "../../composerDraftStore";
import { resetSimilarThreadsHintDismissalsForTest, SimilarThreadsHint } from "./SimilarThreadsHint";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  searchResult: {
    matches: [] as Array<{ environmentId: EnvironmentId; threadId: ThreadId }>,
    query: "",
    isPending: false,
    failed: false,
  },
  shells: new Map<string, { id: ThreadId; title: string; projectId: ProjectId }>(),
}));

vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original()),
  useNavigate: () => mocks.navigate,
}));

vi.mock(import("../../state/queries"), async (original) => ({
  ...(await original()),
  useThreadSearch: ((_envs: readonly EnvironmentId[], query: string) => ({
    ...mocks.searchResult,
    query: mocks.searchResult.query || query,
  })) as never,
}));

vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  readThreadShell: ((ref: { environmentId: EnvironmentId; threadId: ThreadId }) =>
    mocks.shells.get(`${ref.environmentId}:${ref.threadId}`) ?? null) as never,
}));

it("shows same-project hits excluding the active thread, opens on click, and stays dismissed per draft", async () => {
  resetSimilarThreadsHintDismissalsForTest();
  mocks.navigate.mockReset();
  const envId = EnvironmentId.make("env-1");
  const projectA = ProjectId.make("proj-a");
  const projectB = ProjectId.make("proj-b");
  const currentId = ThreadId.make("thread-current");
  const otherProjectId = ThreadId.make("thread-other-project");
  const matchingId = ThreadId.make("thread-match");
  const target = { environmentId: envId, threadId: currentId };

  mocks.shells.clear();
  mocks.shells.set(`${envId}:${currentId}`, {
    id: currentId,
    title: "Current thread",
    projectId: projectA,
  });
  mocks.shells.set(`${envId}:${otherProjectId}`, {
    id: otherProjectId,
    title: "Other project thread",
    projectId: projectB,
  });
  mocks.shells.set(`${envId}:${matchingId}`, {
    id: matchingId,
    title: "Compact model effort track",
    projectId: projectA,
  });
  mocks.searchResult = {
    matches: [
      { environmentId: envId, threadId: currentId },
      { environmentId: envId, threadId: otherProjectId },
      { environmentId: envId, threadId: matchingId },
    ],
    query: "model effort track",
    isPending: false,
    failed: false,
  };

  useComposerDraftStore.getState().setPrompt(target, "model effort track");

  await using screen = await render(
    <SimilarThreadsHint
      target={target}
      environmentId={envId}
      currentThreadId={currentId}
      projectId={projectA}
    />,
    { router: false },
  );

  await expect.element(screen.getByText("Compact model effort track")).toBeVisible();
  await expect.element(screen.getByText("Other project thread")).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Open" }));
  expect(mocks.navigate).toHaveBeenCalledOnce();

  await userEvent.click(screen.getByRole("button", { name: "Dismiss similar thread suggestion" }));
  await expect.element(screen.getByText("Compact model effort track")).not.toBeInTheDocument();

  // Cleanup store draft
  useComposerDraftStore.getState().setPrompt(target, "");
});
