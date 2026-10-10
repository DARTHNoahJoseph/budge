/**
 * One point on Today. Tap → the fan; hold ⅓ s and slide → choose and let go; double-tap → Done (with Undo).
 * A leave-by time can say why. Done reads finished, not celebrated.
 */
import { memo, useState } from 'react';
import { View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { SymbolView } from 'expo-symbols';
import type { PlannerBlock } from '../logic/today/week';
import { fanOptions } from '../logic/today/fan';
import { CHARACTER } from '../design/palette';
import { RADIUS, SPACE } from '../design/space';
import { Pressable, Text, useTheme } from '../ui';
import { useFan } from './FanLayer';
import { S } from '../strings';

const DOT: Record<string, string> = { ...CHARACTER, ink: '#7C8F8A' };

function PointRowImpl({ block, why, onPick }: { block: PlannerBlock; why: string | null; onPick: (block: PlannerBlock, id: string) => void }) {
  const { p } = useTheme();
  const fan = useFan();
  const [showWhy, setShowWhy] = useState(false);
  const options = fanOptions(block);
  const done = block.status === 'done';
  const settled = block.status === 'missed' && !block.recovery.length;

  const pick = (id: string) => onPick(block, id);
  const single = Gesture.Tap()
    .runOnJS(true)
    .onEnd((e, ok) => {
      if (ok) fan.open({ x: e.absoluteX, y: e.absoluteY, options, onPick: pick }, false);
    });
  const double = Gesture.Tap()
    .numberOfTaps(2)
    .maxDelay(250)
    .runOnJS(true)
    .onEnd((_e, ok) => {
      if (ok && block.status === 'pending' && block.actionable) pick('done');
    });
  const hold = Gesture.Pan()
    .activateAfterLongPress(400)
    .runOnJS(true)
    .onStart((e) => fan.open({ x: e.absoluteX, y: e.absoluteY, options, onPick: pick }, true))
    .onUpdate((e) => fan.move(e.absoluteX, e.absoluteY))
    .onEnd(() => fan.release())
    .onFinalize(() => fan.release());
  const gesture = Gesture.Exclusive(hold, double, single);

  const label = [block.title, block.time, block.leaveBy ? `leave by ${block.leaveBy}` : null, done ? 'done' : null].filter(Boolean).join(', ');

  return (
    <View>
      <GestureDetector gesture={options.length ? gesture : Gesture.Tap()}>
        <View
          accessible
          accessibilityLabel={label}
          accessibilityHint={options.length ? 'Double-tap and hold to check in' : undefined}
          accessibilityActions={options.map((o) => ({ name: o.id, label: o.label }))}
          onAccessibilityAction={(e) => pick(e.nativeEvent.actionName)}
          style={{
            flexDirection: 'row', alignItems: 'center', gap: SPACE.m, backgroundColor: p.surface,
            borderRadius: RADIUS.m, paddingHorizontal: SPACE.l, paddingVertical: SPACE.m, minHeight: 56,
            opacity: done || settled ? 0.6 : 1,
          }}
        >
          {done ? (
            <SymbolView name="checkmark.circle.fill" size={20} tintColor={p.done} />
          ) : (
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: DOT[block.color] ?? CHARACTER.budge, marginHorizontal: 5 }} />
          )}
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="headline" style={{ textDecorationLine: done ? 'line-through' : 'none' }}>{block.title}</Text>
            <Text variant="subhead" color="inkSoft">
              {block.time}
              {block.leaveBy && !done ? ` · Leave by ${block.leaveBy}` : ''}
              {settled ? ' · Moved on' : ''}
            </Text>
          </View>
          {why && !done ? (
            <Pressable accessibilityLabel={S.why} onPress={() => setShowWhy((v) => !v)} style={{ paddingHorizontal: SPACE.s }}>
              <SymbolView name="info.circle" size={20} tintColor={p.inkFaint} />
            </Pressable>
          ) : null}
        </View>
      </GestureDetector>
      {showWhy && why ? (
        <Text variant="footnote" color="inkSoft" style={{ marginTop: SPACE.xs, marginLeft: SPACE.l }}>{why}</Text>
      ) : null}
    </View>
  );
}

export const PointRow = memo(PointRowImpl, (a, b) => a.block === b.block && a.why === b.why && a.onPick === b.onPick);
