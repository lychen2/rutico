import { create } from "zustand";
import { persist } from "zustand/middleware";

export type WorkbenchMode = "custom" | "orca" | "full" | "focus";
export const useWorkbenchMode = create<{
  mode: WorkbenchMode;
  resumeMode: "custom" | "orca" | "full";
  setMode: (mode: WorkbenchMode) => void;
}>()(
  persist(
    (set) => ({
      mode: "orca",
      resumeMode: "orca",
      setMode: (mode) =>
        set((state) => ({ mode, resumeMode: mode === "focus" ? state.resumeMode : mode })),
    }),
    {
      name: "t3code:workbench-mode:v1",
      partialize: ({ mode, resumeMode }) => ({ mode, resumeMode }),
      merge: (stored, current) => {
        const mode = (stored as { mode?: unknown } | null)?.mode;
        const resumeMode = (stored as { resumeMode?: unknown } | null)?.resumeMode;
        return {
          ...current,
          mode:
            mode === "custom" || mode === "full" || mode === "focus" || mode === "orca"
              ? mode
              : "orca",
          resumeMode:
            resumeMode === "custom" || resumeMode === "full" || resumeMode === "orca"
              ? resumeMode
              : "orca",
        };
      },
    },
  ),
);
