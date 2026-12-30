import { createElement, forwardRef, type ReactNode, type SVGProps } from "react";

const STROKES = { nav: 2, list: 1.75, inline: 1.5 } as const;

export interface IconProps extends SVGProps<SVGSVGElement> {
  readonly size?: string | number;
  readonly weight?: keyof typeof STROKES;
}

type IconNode = readonly [
  tag: string,
  attributes: SVGProps<SVGElement>,
  children?: readonly IconNode[],
];

function renderNodes(nodes: readonly IconNode[]): ReactNode {
  return nodes.map(([tag, attributes, children], index) =>
    createElement(tag, { ...attributes, key: index }, children && renderNodes(children)),
  );
}

export function createIcon(name: string, nodes: readonly IconNode[]) {
  const Icon = forwardRef<SVGSVGElement, IconProps>(function StardustIcon(
    { size = 24, weight, strokeWidth, className, children, ...props },
    ref,
  ) {
    return (
      <svg
        ref={ref}
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        width={size}
        height={size}
        fill="none"
        stroke="currentColor"
        strokeWidth={weight ? STROKES[weight] : (strokeWidth ?? STROKES.list)}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        data-stardust-icon={name}
        data-icon-context={weight === undefined && strokeWidth === undefined ? "" : undefined}
        aria-hidden={
          props["aria-label"] || props["aria-labelledby"] || props.role || children
            ? undefined
            : true
        }
        {...props}
      >
        {renderNodes(nodes)}
        {children}
      </svg>
    );
  });
  Icon.displayName = name;
  return Icon;
}

export type IconComponent = ReturnType<typeof createIcon>;
