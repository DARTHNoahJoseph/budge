/**
 * The soft cloud under a fan option: the screen's own ground color, thick under the icon and name, feathered to
 * nothing well before its edge — so a fan's icons and names keep their color over anything (an urgency-colored
 * idea, a photo, busy text) without a hard pill. Every fan draws one under each option (orb, idea, note, kind).
 */
import { View } from 'react-native';
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';
import { useTheme } from './ThemeProvider';

export function FanCloud({ id, width, height, left, top }: {
  /** Unique per option on screen (gradient ids are global in SVG). */
  id: string;
  width: number;
  height: number;
  left: number;
  top: number;
}) {
  const { p } = useTheme();
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left, top, width, height }}>
      <Svg width={width} height={height}>
        <Defs>
          <RadialGradient id={`fanCloud-${id}`} cx="50%" cy="50%" rx="50%" ry="50%">
            <Stop offset="0" stopColor={p.ground} stopOpacity="0.9" />
            <Stop offset="0.45" stopColor={p.ground} stopOpacity="0.72" />
            <Stop offset="0.75" stopColor={p.ground} stopOpacity="0.28" />
            <Stop offset="1" stopColor={p.ground} stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Ellipse cx={width / 2} cy={height / 2} rx={width / 2} ry={height / 2} fill={`url(#fanCloud-${id})`} />
      </Svg>
    </View>
  );
}
