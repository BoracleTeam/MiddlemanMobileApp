/**
 * MiniSparkline - Simple sparkline chart component.
 */
import Svg, { Path } from "react-native-svg";

interface MiniSparklineProps {
  values: number[];
  color: string;
}

export function MiniSparkline({ values, color }: MiniSparklineProps) {
  const width = 120;
  const height = 32;

  if (values.length < 2) return null;

  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1, max - min);

  const path = values
    .map((v, i) => {
      const x = (i / Math.max(1, values.length - 1)) * width;
      const y = height - ((v - min) / span) * (height - 4) - 2;
      return `${i === 0 ? "M" : "L"}${x} ${y}`;
    })
    .join(" ");

  return (
    <Svg width={width} height={height}>
      <Path
        d={path}
        stroke={color}
        strokeWidth={2.5}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
