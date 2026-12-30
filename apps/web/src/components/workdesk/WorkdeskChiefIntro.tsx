import { useOrgSnapshot } from "../../state/organization";
import { chiefExamples } from "./chiefExamples";
import { useWorkdeskCopy } from "./useWorkdeskCopy";
import ChatMarkdown from "../ChatMarkdown";
import { LiveAssistantAvatar } from "./AssistantAvatar";
import { useWorkdeskStore } from "./workdeskStore";

/** The chief's self-introduction (DESIGN.md: the chief's fixed conversation opens with it). */
const CHIEF_INTRO =
  "I’m the Muteki chief. Tell me what you want to accomplish; I’ll break it down, pick the models, hand out the work and check it. When something needs your decision, is stuck, or is ready for review, I’ll tell you here.";

/**
 * The first message of the chief's one conversation: 星宝 and a short self-introduction with
 * three goals to try. It leads the timeline, so it is there every time the chief is opened
 * without costing a model run.
 */
export function WorkdeskChiefIntro({
  examples,
  onPickExample,
}: {
  /** Only an empty conversation, with nothing to decide, offers goals to try. */
  readonly examples: boolean;
  /** Puts the example in the composer; the user still decides whether to send it. */
  readonly onPickExample: (text: string) => void;
}) {
  const { snapshot } = useOrgSnapshot();
  const { text: uiText, locale } = useWorkdeskCopy();
  const suggestions = chiefExamples(snapshot.bots.find((bot) => bot.id === "bot-release"), locale);
  const intro = uiText(CHIEF_INTRO);
  const asking = useWorkdeskStore((state) => state.shownJudgmentId !== null);
  // The same lane and markdown type as every other message of the chief's chat; the avatar sits
  // in the gutter exactly where a first assistant row's would.
  return (
    <div className="messages-timeline-row-frame" data-workdesk-chief-intro="timeline">
      <div className="chat-content-lane pt-2 pb-4">
        <div data-chief-chat-row="star">
          <span data-chief-chat-avatar="">
            <LiveAssistantAvatar bot={{ id: "bot-chief", isChief: true }} size={20} />
          </span>
          <div className="relative min-w-0 px-1 py-0.5">
            <ChatMarkdown text={intro} cwd={undefined} />
          </div>
          {examples && !asking ? (
            <div className="mt-2 flex flex-wrap gap-2 px-1" data-workdesk-chief-examples="">
              {suggestions.map(({ label, prompt }) => {
                return (
                  <button
                    key={label}
                    type="button"
                    className="chief-intro-example focus-visible:outline-2 focus-visible:outline-ring"
                    onClick={() => onPickExample(prompt)}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
