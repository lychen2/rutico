import { AlertCircle, Clock, MoreHorizontal } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { uiText } from "../../i18n";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Menu, MenuPopup, MenuItem, MenuTrigger } from "../ui/menu";
import { WorkbenchDisclosure } from "../sidebar/WorkbenchDisclosure";
import { useOrgCommands } from "../../state/organization";
import { toastManager } from "../ui/toast";
import type { stateBarModel } from "./chiefDeskLogic";
import styles from "./chiefDesk.module.css";

export function Withdraw({ id, menu = false }: { id: string; menu?: boolean }) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const commands = useOrgCommands();
  async function withdraw() {
    if (busy) return;
    setBusy(true);
    await (async () => {
      try {
        const r = await commands.cancelWorkItem(id);
        if (r.ok) setOpen(false);
        else toastManager.add({ type: "error", title: r.message });
      } catch {
        toastManager.add({
          type: "error",
          title: uiText("Withdrawal unconfirmed. Check the task status."),
        });
      }
    })().finally(() => {
      setBusy(false);
    });
  }
  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        if (!busy) setOpen(v);
      }}
    >
      {menu ? (
        <Menu>
          <MenuTrigger aria-label={uiText("Task actions")} ref={anchor}>
            <MoreHorizontal />
          </MenuTrigger>
          <MenuPopup>
            <MenuItem className="text-destructive-foreground" onClick={() => setOpen(true)}>
              {uiText("Withdraw task")}
            </MenuItem>
          </MenuPopup>
        </Menu>
      ) : (
        <PopoverTrigger className={styles["cd-btn"]} data-tone="danger-text">
          {uiText("Withdraw task")}
        </PopoverTrigger>
      )}
      <PopoverPopup
        {...(menu ? { anchor } : {})}
        align="end"
        padding="none"
        className="w-[260px] p-3"
      >
        <strong className="text-[13px]">{uiText("Stop tracking this task?")}</strong>
        <p className="mt-1 text-xs text-muted-foreground">
          {uiText("Generated files will be kept.")}
        </p>
        <div className="mt-3 flex justify-end gap-2">
          <button
            disabled={busy}
            className={styles["cd-btn"]}
            data-tone="secondary"
            onClick={() => setOpen(false)}
          >
            {uiText("Cancel")}
          </button>
          <button
            className={styles["cd-btn"]}
            data-tone="danger"
            disabled={busy}
            onClick={() => void withdraw()}
          >
            {uiText("Confirm withdrawal")}
          </button>
        </div>
      </PopoverPopup>
    </Popover>
  );
}

export function ChiefTaskStateBar({
  id,
  model,
  prior,
  focus,
  decision,
  accept,
  expanded,
  toggle,
}: {
  id: string;
  model: ReturnType<typeof stateBarModel>;
  prior: (() => void) | undefined;
  focus: (prompt?: string) => void;
  decision: ReactNode;
  accept: ReactNode;
  expanded: boolean;
  toggle: () => void;
}) {
  const stuck = model?.kind === "blocked";
  const neutral = model?.kind === "prior";
  const Icon = neutral ? Clock : AlertCircle;
  return (
    <div className={styles["cd-statewrap"]}>
      <WorkbenchDisclosure appear open={!!model}>
        <div className={styles["cd-statebar"]} data-task-state={model?.kind}>
          <Icon />
          <span key={model?.text} title={model?.text}>
            {model?.text}
          </span>
          <div className={styles["cd-btns"]}>
            {neutral ? (
              prior && (
                <button className={styles["cd-btn"]} data-tone="tertiary" onClick={prior}>
                  {uiText("See prior task")}
                </button>
              )
            ) : model?.kind === "accept" ? (
              accept
            ) : (
              <>
                <button
                  className={styles["cd-btn"]}
                  data-tone={expanded ? "secondary" : "primary"}
                  aria-expanded={decision ? expanded : undefined}
                  onClick={() =>
                    decision
                      ? toggle()
                      : focus(stuck ? uiText("Resolved, please continue.") : undefined)
                  }
                >
                  {uiText(stuck ? "Continue handling" : decision ? "Go answer" : "Go reply")}
                </button>
                {stuck && <Withdraw id={id} />}
              </>
            )}
          </div>
        </div>
      </WorkbenchDisclosure>
      <WorkbenchDisclosure appear open={!!model && expanded && !!decision}>
        <div className={styles["cd-sheet"]}>{decision}</div>
      </WorkbenchDisclosure>
    </div>
  );
}
