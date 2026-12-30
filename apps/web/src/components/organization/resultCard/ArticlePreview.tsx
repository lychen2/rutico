import { createElement, memo, type ReactNode } from "react";

import type { ResultPreview } from "./resultCardStore";

// The server's token list is the whole input. Only these tags are built, from fixed components
// and text nodes; no markup from the draft is ever parsed here.
const TAGS: Record<string, string> = {
  article: "div",
  section: "div",
  h1: "h4",
  h2: "h5",
  h3: "h6",
  p: "p",
  strong: "strong",
  em: "em",
  span: "span",
  blockquote: "blockquote",
  ol: "ol",
  ul: "ul",
  li: "li",
};

interface Frame {
  readonly tag: string | null;
  readonly children: ReactNode[];
}

function build({ layout, pictures }: ResultPreview): ReactNode[] {
  const stack: Frame[] = [{ tag: null, children: [] }];
  let key = 0;
  const push = (node: ReactNode) => stack.at(-1)!.children.push(node);
  const close = () => {
    const frame = stack.pop()!;
    push(
      frame.tag
        ? createElement(frame.tag, { key: key++ }, ...frame.children)
        : createElement("span", { key: key++ }, ...frame.children),
    );
  };
  for (const { kind, value } of layout) {
    if (kind === "text") push(value);
    else if (kind === "break") push(<br key={key++} />);
    else if (kind === "image") {
      const picture = pictures.get(value);
      if (picture)
        push(
          <img
            key={key++}
            src={picture.url}
            width={picture.width}
            height={picture.height}
            alt=""
            draggable={false}
          />,
        );
    } else if (kind === "open") {
      stack.push({ tag: Object.hasOwn(TAGS, value) ? TAGS[value]! : null, children: [] });
    } else if (stack.length > 1) close();
  }
  while (stack.length > 1) close();
  return stack[0]!.children;
}

/** The article as it reads on a phone. */
export const ArticlePreview = memo(function ArticlePreview({
  preview,
}: {
  readonly preview: ResultPreview;
}) {
  return <div className="rc-phone">{build(preview)}</div>;
});
