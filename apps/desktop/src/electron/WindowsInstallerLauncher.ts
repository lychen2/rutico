// oxlint-disable effecttsgo/global-timers -- Bound the child process handshake outside the Effect runtime.
// oxlint-disable effecttsgo/node-builtin-import -- Windows PowerShell installer handoff.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

export async function spawnWindowsInstaller(script: string, logPath: string): Promise<void> {
  const system = NodePath.join(process.env.SystemRoot ?? "C:\\Windows", "System32");
  const host = NodePath.join(system, "conhost.exe");
  const powershell = NodePath.join(system, "WindowsPowerShell", "v1.0", "powershell.exe");
  try {
    const args = [
      "--headless",
      powershell,
      "-NoLogo",
      "-NoProfile",
      "-NonInteractive",
      "-EncodedCommand",
      Buffer.from(script, "utf16le").toString("base64"),
    ];
    // CreateProcessW allows 32,767 UTF-16 units including quotes and the final NUL.
    if (host.length + args.join(" ").length + 6 > 32767) {
      throw new Error("Installer command line too long.");
    }
    // DETACHED_PROCESS can make Windows PowerShell silently exit before executing any code.
    // A non-detached process can die with Node's job. Detach a windowless console
    // host instead, so PowerShell has a console and survives the parent.
    const child = NodeChildProcess.spawn(host, args, {
      cwd: NodePath.dirname(logPath),
      detached: true,
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
    });
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => fail(new Error("Installer readiness timed out.")), 15000);
      function fail(error: Error) {
        clearTimeout(timer);
        reject(error);
      }
      function exited(code: number | null) {
        fail(new Error(`Installer exited before readiness (${code}).`));
      }
      child.once("error", fail);
      child.once("exit", exited);
      child.stdout.once("error", fail);
      let output = "";
      child.stdout.setEncoding("ascii").on("data", (chunk: string) => {
        output = output.slice(-32) + chunk;
        if (!output.includes("MUTEKI_READY\n") && !output.includes("MUTEKI_READY\r\n")) return;
        clearTimeout(timer);
        child.off("exit", exited);
        resolve();
      });
    })
      .catch((error: unknown) => {
        if (child.pid && child.exitCode === null) child.kill();
        throw error;
      })
      .finally(() => child.stdout.destroy());
    child.unref();
  } catch (cause) {
    await NodeFS.promises
      .appendFile(logPath, `Installer launch failed: ${String(cause)}\n`)
      .catch(() => {});
    throw cause;
  }
}
