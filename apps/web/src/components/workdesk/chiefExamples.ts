import { assistantDisplayName } from "./assistantDisplayName";
import { readUiLocale } from "../../i18n";

export function chiefExamples(reviewer?: { id: string; name: string }, locale = readUiLocale()) {
  const deskText = (zh: string, en: string) => (locale === "en" ? en : zh);
  const name = reviewer && assistantDisplayName(reviewer, locale);
  return [
    {
      label: deskText(
        name ? `写一段自我介绍，再让${name}挑毛病` : "写一段自我介绍，再请人独立检查",
        name && reviewer?.name !== "检查助手" ? `Write a bio and ask ${name} to review it` : "Write a bio and get a second opinion",
      ),
      prompt: deskText(
        `写一段自我介绍。没有我的资料时，请用虚构人物示范，并标明是虚构的。先写初稿，再${name ? `交给「${name}」` : "派一个单独的任务"}独立检查。等检查意见回来后，告诉我哪句话有问题、为什么，再给我修改后的版本。只在这里回复。`,
        `Write a short bio for me. If you don’t know my background, clearly label it as a fictional example. Draft it, then ${name ? `ask “${name}”` : "delegate a separate review"} to get a second opinion. Wait for the feedback, point out a sentence that needs work and explain why, then show the revised bio. Reply only here.`,
      ),
    },
    {
      label: deskText("给周末出三种安排，帮我选一个", "Suggest three weekend plans and pick one"),
      prompt: deskText("给这个周末想三种就近、少花钱的安排：放松一下、活动身体、探索新地方。各写一个半天的计划，比较后帮我选一个，说说理由。只给建议，不要预订。", "Suggest three low-cost ways to spend half a day nearby this weekend. Make one relaxing, one active and one about exploring. Compare them, pick one for me and explain why. Don’t book anything."),
    },
    {
      label: deskText("把我的一个想法，拆成今天能做的三步", "Turn an idea into three steps for today"),
      prompt: deskText("把我的想法拆成今天能做的三步，每一步写清怎么开始。如果最后一行没填，先用「每天读书」示范，再邀请我换成自己的想法，不要连续提问。\n我的想法：", "Turn my idea into three steps I can take today. Show me how to start each one. If I leave the last line blank, use reading every day as an example, then invite me to try my own idea. Don’t ask a series of questions.\nMy idea: "),
    },
  ];
}
