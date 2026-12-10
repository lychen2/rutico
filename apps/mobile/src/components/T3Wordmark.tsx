import type { ColorValue } from "react-native";
import Svg, { Path } from "react-native-svg";
import { withUniwind } from "uniwind";

const ThemedPath = withUniwind(Path);

export function T3Wordmark(props: {
  readonly height: number;
  readonly color?: ColorValue;
  readonly colorClassName?: string;
}) {
  return (
    <Svg
      // oxlint-disable-next-line t3code/no-untranslated-copy -- product wordmark
      accessibilityLabel="Muteki"
      height={props.height}
      width={props.height}
      viewBox="20 20 88 88"
    >
      <ThemedPath
        d="M31 61.5V28.8C31 25.8 33.5 23.3 36.5 23.3H38.5C40.5 23.3 42.3 24.3 43.4 25.9L64 48.2L84.6 25.9C85.7 24.3 87.5 23.3 89.5 23.3H91.5C94.5 23.3 97 25.8 97 28.8V61.5C97 63.2 95.7 64.5 94 64.5H86.5C84.8 64.5 83.5 63.2 83.5 61.5V42.8L68 59.3C65.8 61.6 62.2 61.6 60 59.3L44.5 42.8V61.5C44.5 63.2 43.2 64.5 41.5 64.5H34C32.3 64.5 31 63.2 31 61.5Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
      />
      <ThemedPath
        d="M27.9 72.5H44.1A2.9 2.9 0 0 1 47 75.4A2.9 2.9 0 0 1 44.1 78.3H27.9A2.9 2.9 0 0 1 25 75.4A2.9 2.9 0 0 1 27.9 72.5Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
        fillOpacity={0.62}
      />
      <ThemedPath
        d="M55.2 71.2H72.8A3.2 3.2 0 0 1 76 74.4A3.2 3.2 0 0 1 72.8 77.6H55.2A3.2 3.2 0 0 1 52 74.4A3.2 3.2 0 0 1 55.2 71.2Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
        fillOpacity={0.85}
      />
      <ThemedPath
        d="M83.9 72.5H100.1A2.9 2.9 0 0 1 103 75.4A2.9 2.9 0 0 1 100.1 78.3H83.9A2.9 2.9 0 0 1 81 75.4A2.9 2.9 0 0 1 83.9 72.5Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
        fillOpacity={0.62}
      />
      <ThemedPath
        d="M40 86.2 H84.5 C87.4 86.2 89.1 89.3 87.6 91.8 L83.8 98.2 C82.5 100.4 80.1 101.7 77.6 101.7 H54 C51.9 101.7 50.5 99.6 51.4 97.7 C52 96.5 53.2 95.8 54.6 95.8 H77.2 L79.8 91.6 H40 C38.5 91.6 37.3 90.4 37.3 88.9 C37.3 87.4 38.5 86.2 40 86.2 Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
        fillOpacity={0.82}
      />
      <ThemedPath
        d="M40.6 96H44.4A2.6 2.6 0 0 1 47 98.6A2.6 2.6 0 0 1 44.4 101.2H40.6A2.6 2.6 0 0 1 38 98.6A2.6 2.6 0 0 1 40.6 96Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
        fillOpacity={0.45}
      />
    </Svg>
  );
}
