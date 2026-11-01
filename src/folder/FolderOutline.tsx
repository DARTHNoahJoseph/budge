/**
 * A folder's outline, drawn big: the open card's shape (src/logic/folder/shape.ts CARD_SHAPE) filled with the card's
 * surface, stroked in the idea's urgency color — or, before it has one, bright white — with a soft glow around it
 * (wider, fainter strokes under the fill, so the glow only shows outside). The lip (the tab) carries a gradient: a
 * shadow at its foot that lights up toward its tip (founder, 2026-11-01).
 */
import Svg, { Defs, G, LinearGradient, Path, Stop } from 'react-native-svg';
import { folderTabPath, shapedFolderPath, type FolderShape } from '../logic/folder/shape';

/** The glow's strokes, outermost first: width and opacity. */
const GLOW: readonly [number, number][] = [[16, 0.06], [10, 0.12], [5, 0.26]];
const PAD = 10;

export function FolderOutline({ id, width, height, shape, stroke, fill, color, lit, glow }: {
  /** Unique on screen (SVG gradient ids are global). */
  id: string;
  width: number;
  height: number;
  shape: FolderShape;
  stroke: string;
  fill: string;
  /** The outline's color. */
  color: string;
  /** The color the lip lights up to at its tip. */
  lit: string;
  glow: boolean;
}) {
  if (width <= 0 || height <= 0) return null;
  const sw = 2;
  const d = shapedFolderPath(width, height, sw, shape);
  const lip = folderTabPath(width, sw, shape);
  return (
    <Svg width={width + PAD * 2} height={height + PAD * 2} style={{ position: 'absolute', left: -PAD, top: -PAD }} pointerEvents="none">
      <Defs>
        <LinearGradient id={`lip-${id}`} x1="0" y1="1" x2="0" y2="0">
          <Stop offset="0" stopColor="#000000" stopOpacity="0.18" />
          <Stop offset="0.45" stopColor={lit} stopOpacity="0.08" />
          <Stop offset="1" stopColor={lit} stopOpacity="0.55" />
        </LinearGradient>
      </Defs>
      <G transform={`translate(${PAD} ${PAD})`}>
        {glow ? GLOW.map(([w, o]) => <Path key={w} d={d} fill="none" stroke={color} strokeOpacity={o} strokeWidth={w} strokeLinejoin="round" />) : null}
        <Path d={d} fill={fill} stroke={stroke} strokeWidth={sw} strokeLinejoin="round" />
        <Path d={lip} fill={`url(#lip-${id})`} />
      </G>
    </Svg>
  );
}
