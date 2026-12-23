/**
 * One point on Today. Tap → the fan; hold ⅓ s and slide → choose and let go; double-tap → Done (with Undo).
 * A leave-by time can say why. Done reads finished, not celebrated.
 */
import { memo, useEffect, useRef, useState } from 'react';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { SymbolView } from 'expo-symbols';
import type { PlannerBlock } from '../logic/today/week';
import { fanOptions } from '../logic/today/fan';
import { CHARACTER } from '../design/palette';
import { SPRINGS } from '../design/motion';
import { haptic } from '../design/haptics';
import { RADIUS, SPACE } from '../design/space';
import { Pressable, Sym, Text, useTheme } from '../ui';
import { useStore } from '../data/StoreProvider';
import type { Follow } from '../logic/sync/follow';
import { useFan } from './FanLayer';
import { S } from '../strings';

const DOT: Record<string, string> = { ...CHARACTER, ink: '#7C8F8A' };

function PointRowImpl({ block, why, onPick }: { block: PlannerBlock; why: string | null; onPick: (block: PlannerBlock, id: string, at?: Follow) => void }) {
  const { p } = useTheme();
  const store = useStore();
  const fan = useFan();
  const [showWhy, setShowWhy] = useState(false);
  const options = fanOptions(block);
  const done = block.status === 'done';
  // Marked done while on screen: the check bounces in once (a quiet acknowledgement, not a celebration).
  const wasDone = useRef(done);
  const justDone = done && !wasDone.current;
  useEffect(() => {
    wasDone.current = done;
  }, [done]);
  const settled = block.status === 'missed' && !block.recovery.length;

  const pick = (id: string) => onPick(block, id);
  // The fan stays out a while: what's chosen is for this point as it is now, whatever ids a pull gives it.
  const open = (x: number, y: number, held: boolean) => {
    const at = store.follow();
    fan.open({ x, y, options, onPick: (id) => onPick(block, id, at) }, held);
  };
  const single = Gesture.Tap()
    .runOnJS(true)
    .onEnd((e, ok) => {
      if (ok) open(e.absoluteX, e.absoluteY, false);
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
    .onStart((e) => open(e.absoluteX, e.absoluteY, true))
    .onUpdate((e) => fan.move(e.absoluteX, e.absoluteY))
    .onEnd(() => fan.release())
    .onFinalize(() => fan.release());
  // Swipe a pending point: right = Done, left = Not today. A tick where letting go would act.
  const SWIPE = 96;
  const dx = useSharedValue(0);
  const armedRef = useRef<0 | 1 | -1>(0);
  const canSwipe = block.status === 'pending' && block.actionable;
  const swipe = Gesture.Pan()
    .enabled(canSwipe)
    .activeOffsetX([-16, 16])
    .failOffsetY([-12, 12])
    .runOnJS(true)
    .onUpdate((e) => {
      dx.value = e.translationX;
      const armed = e.translationX > SWIPE ? 1 : e.translationX < -SWIPE ? -1 : 0;
      if (armed !== armedRef.current) {
        armedRef.current = armed;
        if (armed) haptic('select');
      }
    })
    .onEnd((_e, success) => {
      const armed = armedRef.current;
      armedRef.current = 0;
      dx.value = withSpring(0, { ...SPRINGS.snappy });
      if (!success) return; // interrupted (a call, Control Center): never act
      if (armed === 1) pick('done');
      else if (armed === -1) pick('missed');
    });
  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: dx.value }] }));
  const gesture = Gesture.Exclusive(hold, swipe, double, single);

  const label = [block.title, block.folderTitle, block.time, block.leaveBy ? `leave by ${block.leaveBy}` : null, done ? 'done' : null].filter(Boolean).join(', ');

  return (
    <View>
      {canSwipe ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: SPACE.l, borderRadius: RADIUS.m }}>
          <Text variant="subhead" color="done">{S.checkedDone}</Text>
          <Text variant="subhead" color="inkSoft">{S.notTodayShort}</Text>
        </View>
      ) : null}
      <GestureDetector gesture={options.length ? gesture : Gesture.Tap()}>
        <Animated.View style={rowStyle}>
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
            <Sym name="checkmark.circle.fill" size={20} tintColor={p.done} playNow={justDone} />
          ) : (
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: DOT[block.color] ?? CHARACTER.budge, marginHorizontal: 5 }} />
          )}
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="headline" style={{ textDecorationLine: done ? 'line-through' : 'none' }}>{block.title}</Text>
            <Text variant="subhead" color="inkSoft">
              {block.time}
              {block.folderTitle ? ` · ${block.folderTitle}` : ''}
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
        </Animated.View>
      </GestureDetector>
      {showWhy && why ? (
        <Text variant="footnote" color="inkSoft" style={{ marginTop: SPACE.xs, marginLeft: SPACE.l }}>{why}</Text>
      ) : null}
    </View>
  );
}

export const PointRow = memo(PointRowImpl, (a, b) => a.block === b.block && a.why === b.why && a.onPick === b.onPick);
