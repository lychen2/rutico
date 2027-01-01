import type { OrchestrationV2UserInputQuestion } from "@t3tools/contracts";
import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";

type Element = DefaultTreeAdapterTypes.Element;
type Node = DefaultTreeAdapterTypes.ChildNode;
type Option = OrchestrationV2UserInputQuestion["options"][number];

function attr(element: Element, name: string) {
  return element.attrs.find((entry) => entry.name === name)?.value;
}

function text(node: Node): string {
  if ("value" in node) return node.value;
  if (!("tagName" in node) || ["script", "style", "select", "textarea"].includes(node.tagName))
    return "";
  if (node.tagName === "img") return attr(node, "alt") ?? "";
  return node.childNodes.map(text).join(" ").replace(/\s+/g, " ").trim();
}

interface Field {
  name: string;
  prompt: string;
  kind: string;
  options: Option[];
  count: number;
  required: boolean;
  initial?: string;
}

// OMP 19 sends ask (including legacy questions) as HTML. Only project data into
// native controls; never render the markup or fetch any referenced resources.
export function parseOmpForm(html: string) {
  const root = parseFragment(html);
  const fields = new Map<string, Field>();
  const labels = new Map<string, string>();
  const elements: Element[] = [];
  function collect(nodes: Node[]) {
    for (const node of nodes) {
      if (!("tagName" in node) || ["script", "style", "template"].includes(node.tagName)) continue;
      elements.push(node);
      const target = attr(node, "for");
      if (node.tagName === "label" && target) labels.set(target, text(node));
      collect(node.childNodes);
    }
  }
  collect(root.childNodes);
  const context: string[] = [];
  let legend = "";
  let deck: Element | undefined;
  for (const element of elements) {
    const tag = element.tagName;
    if (tag === "booldeck") deck = element;
    if (tag === "fieldset") legend = "";
    if (tag === "legend") legend = text(element);
    if (["p", "h1", "h2", "h3", "li", "pre", "tr"].includes(tag) && !deck) {
      const content = text(element);
      if (
        content &&
        !element.childNodes.some(
          (child) =>
            "tagName" in child && ["label", "input", "select", "textarea"].includes(child.tagName),
        )
      )
        context.push(content);
    }
    if (!["input", "textarea", "select", "card"].includes(tag)) continue;
    const name = attr(element, "name");
    if (!name?.trim()) continue;
    const kind = tag === "input" ? (attr(element, "type")?.toLowerCase() ?? "text") : tag;
    if (["hidden", "button", "submit", "reset", "file", "image"].includes(kind)) continue;
    if (kind === "password") return undefined;
    const choice = kind === "radio" || kind === "checkbox";
    let parent = element.parentNode;
    while (parent && "tagName" in parent && parent.tagName !== "label") parent = parent.parentNode;
    const label =
      labels.get(attr(element, "id") ?? "") ??
      (parent && "tagName" in parent ? text(parent) : attr(element, "aria-label"));
    const title =
      kind === "card"
        ? text(element)
        : choice
          ? legend
          : label || legend || attr(element, "placeholder");
    let field = fields.get(name);
    if (!field) {
      const prompt = [...context, title].filter(Boolean).join("\n\n").trim() || name.trim();
      context.length = 0;
      field = { name, kind, prompt, required: false, options: [], count: 0 };
      fields.set(name, field);
    } else if (!choice || field.kind !== kind) return undefined;
    field.required ||= attr(element, "required") !== undefined;
    const options = field.options;
    if (choice) {
      field.count++;
      if (attr(element, "disabled") !== undefined) continue;
      const value = attr(element, "value") ?? "on";
      const caption = label?.trim() || value.trim() || name.trim();
      options.push({ label: caption, description: caption, value });
    } else if (kind === "select") {
      field.kind = attr(element, "multiple") === undefined ? "select" : "multiple";
      for (const child of element.childNodes) {
        if (!("tagName" in child)) continue;
        for (const option of child.tagName === "optgroup" ? child.childNodes : [child]) {
          if (!("tagName" in option) || option.tagName !== "option") continue;
          field.count++;
          if (attr(option, "disabled") !== undefined || attr(child, "disabled") !== undefined)
            continue;
          const value = attr(option, "value") ?? text(option);
          const caption =
            attr(option, "label")?.trim() || text(option) || value.trim() || name.trim();
          options.push({ label: caption, description: caption, value });
        }
      }
    } else if (kind === "card") {
      for (const [key, value, fallback] of [
        ["yes", "true", "Yes"],
        ["no", "false", "No"],
      ] as const) {
        const caption = (deck && attr(deck, key)?.trim()) || fallback;
        options.push({ label: caption, description: caption, value });
      }
    } else {
      field.initial =
        kind === "textarea"
          ? element.childNodes.map(text).join("")
          : (attr(element, "value") ?? "");
    }
  }
  const questions: OrchestrationV2UserInputQuestion[] = [];
  for (const field of fields.values()) {
    const { kind, options, name, prompt, initial, count } = field;
    if (!options.length && initial === undefined) continue;
    const multiSelect = kind === "checkbox" || (kind === "multiple" && count > 1);
    const allowOther =
      (kind === "radio" || kind === "checkbox") &&
      count > 1 &&
      !options.some((option) => /^other\b/i.test(option.label));
    questions.push({
      id: name,
      header: "Question",
      question: prompt,
      options,
      multiSelect,
      required: field.required,
      allowCustomAnswer: initial !== undefined || allowOther,
      ...(initial === undefined ? {} : { initialAnswer: initial }),
    });
  }
  if (!questions.length) return undefined;
  return {
    questions,
    response(answers: Record<string, unknown>) {
      const data: Record<string, unknown> = Object.create(null);
      for (const question of questions) {
        const field = fields.get(question.id)!;
        const answer = answers[question.id];
        if (field.kind === "card") {
          if (answer === "true" || answer === "false") data[field.name] = answer === "true";
        } else if (question.multiSelect) {
          const values = Array.isArray(answer)
            ? answer
            : typeof answer === "string"
              ? [answer]
              : [];
          if (field.count > 1) data[field.name] = values;
          else if (values.length) data[field.name] = values[0];
        } else if (typeof answer === "string") data[field.name] = answer;
      }
      return { data };
    },
  };
}
