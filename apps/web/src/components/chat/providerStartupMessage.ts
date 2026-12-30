import { deskText } from "../workdesk/deskText";

// An early process exit does not establish whether credentials or connectivity failed.
export function providerStartupMessage(message: string) {
  return /^Claude Code process exited with code \d+ before it started\. Check the server logs for the provider's output, then retry the turn\.$/.test(message)
    ? deskText(
        "Claude 没能启动，请检查网络和账号后再试。",
        "Claude could not start. Check your connection and sign-in, then try again.",
      )
    : null;
}

export function welcomeStatusMessage(detail: string) {
  if (/^(?:Codex app-server provider probe failed|Claude Agent CLI failed)/i.test(detail)) {
    return deskText(
      "暂时无法连接，请打开设置检查安装和登录状态。",
      "Could not connect. Open setup to check your installation and sign-in.",
    );
  }
  return providerStartupMessage(detail) ?? detail;
}
