/**
 * The widget ("Budge 2 — Next") and the Live Activity, drawn by iOS with SwiftUI (Expo UI). Each layout carries the
 * 'widget' directive: Babel turns it into a string that runs inside the widget's own runtime, where the Expo UI
 * components and modifiers are globals — so a layout may use only those and its props (no helpers, no constants
 * from this file). What to show is worked out in the app: src/logic/widgets/glance.ts.
 * Only imported in a development build (src/widgets/useGlance.ts looks for expo-widgets first).
 */
import { Button, HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { buttonStyle, font, foregroundStyle, frame, lineLimit, padding, resizable, widgetURL } from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, createWidget, type LiveActivityEnvironment, type WidgetEnvironment } from 'expo-widgets';
import type { NextUpProps } from '../logic/widgets/glance';
import type { OrbFiles } from './orbGlance';

/** `orbLight`/`orbDark`: file URLs of the still orb (src/widgets/orbGlance.ts writes them); empty → the symbol. */
export type LiveProps = { title: string; phase: 'now' | 'leave'; leaveBy: string | null; start: number; end: number; orbLight: string; orbDark: string };

function NextUp(props: NextUpProps & Partial<OrbFiles>, env: WidgetEnvironment) {
  'widget';
  if (env.widgetFamily === 'accessoryInline') {
    return <Text>{props.title ? `${props.title} · ${props.time}` : (props.empty ?? 'Budge')}</Text>;
  }
  if (env.widgetFamily === 'accessoryRectangular') {
    return (
      <VStack alignment="leading" spacing={1} modifiers={[widgetURL('budge2://today')]}>
        <Text modifiers={[font({ weight: 'semibold', size: 15 }), lineLimit(1)]}>{props.title ?? 'Budge'}</Text>
        <Text modifiers={[font({ size: 13 }), lineLimit(1)]}>{props.title ? (props.leaveBy ? `Leave by ${props.leaveBy}` : (props.time ?? '')) : (props.empty ?? '')}</Text>
      </VStack>
    );
  }
  const medium = env.widgetFamily === 'systemMedium';
  return (
    <VStack alignment="leading" spacing={4} modifiers={[widgetURL('budge2://today'), padding({ all: 2 })]}>
      <HStack spacing={6}>
        {(env.colorScheme === 'dark' ? props.orbDark : props.orbLight) ? (
          <Image uiImage={(env.colorScheme === 'dark' ? props.orbDark : props.orbLight) ?? ''} modifiers={[resizable(), frame({ width: 18, height: 18 })]} />
        ) : (
          <Image systemName="circle.hexagongrid.fill" size={13} color="#1E8F76" />
        )}
        <Text modifiers={[font({ size: 12, weight: 'semibold' }), foregroundStyle('#1E8F76')]}>{props.title ? 'NEXT' : 'TODAY'}</Text>
        <Spacer />
        {props.left > 1 ? <Text modifiers={[font({ size: 12 }), foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>{`${props.left} left`}</Text> : null}
      </HStack>
      <Spacer />
      <Text modifiers={[font({ size: medium ? 20 : 17, weight: 'bold' }), lineLimit(2)]}>{props.title ?? (props.empty ?? '')}</Text>
      {props.title ? <Text modifiers={[font({ size: 14 }), foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>{props.time ?? ''}</Text> : null}
      {props.leaveBy ? <Text modifiers={[font({ size: 13, weight: 'semibold' }), foregroundStyle('#1E8F76')]}>{`Leave by ${props.leaveBy}`}</Text> : null}
      {medium && props.then ? <Text modifiers={[font({ size: 13 }), foregroundStyle({ type: 'hierarchical', style: 'tertiary' }), lineLimit(1)]}>{`Then: ${props.then}`}</Text> : null}
    </VStack>
  );
}

/**
 * The Dynamic Island at rest is the orb alone, beside the camera (founder, 2026-12-19: the orb and the time stretched
 * across the whole top). Hold it and the island opens downward: the point, its countdown, and Hide (target
 * `live-hide`, handled in useGlance: gone for that point, back for the next). The Lock Screen gets one slim row.
 */
function Live(props: LiveProps, env: LiveActivityEnvironment) {
  'widget';
  const until = props.phase === 'now' ? new Date(props.end) : new Date(props.start);
  const label = props.phase === 'now' ? 'ends in' : props.leaveBy ? `Leave by ${props.leaveBy}` : 'starts in';
  const orbFile = env.colorScheme === 'dark' ? props.orbDark : props.orbLight;
  const orb = (size: number, file: string) =>
    file ? (
      <Image uiImage={file} modifiers={[resizable(), frame({ width: size, height: size })]} />
    ) : (
      <Image systemName="circle.hexagongrid.fill" size={size * 0.7} color="#1E8F76" />
    );
  return {
    banner: (
      <HStack spacing={10} modifiers={[padding({ horizontal: 14, vertical: 8 })]}>
        {orb(30, orbFile)}
        <VStack alignment="leading" spacing={0}>
          <Text modifiers={[font({ size: 15, weight: 'semibold' }), lineLimit(1)]}>{props.title}</Text>
          <Text modifiers={[font({ size: 12 }), foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>{label}</Text>
        </VStack>
        <Spacer />
        <Text timerInterval={{ lower: new Date(), upper: until }} countsDown modifiers={[font({ size: 18, weight: 'semibold', design: 'rounded' })]} />
        <Button systemImage="xmark" label="Hide" target="live-hide" modifiers={[buttonStyle('plain'), font({ size: 13 }), foregroundStyle({ type: 'hierarchical', style: 'secondary' })]} />
      </HStack>
    ),
    // The island is always dark.
    compactLeading: orb(22, props.orbDark),
    minimal: orb(22, props.orbDark),
    expandedLeading: orb(40, props.orbDark),
    expandedCenter: <Text modifiers={[font({ size: 16, weight: 'semibold' }), lineLimit(1)]}>{props.title}</Text>,
    expandedBottom: (
      <HStack spacing={10} modifiers={[padding({ horizontal: 6, vertical: 4 })]}>
        <VStack alignment="leading" spacing={0}>
          <Text modifiers={[font({ size: 12 }), foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>{label}</Text>
          <Text timerInterval={{ lower: new Date(), upper: until }} countsDown modifiers={[font({ size: 28, weight: 'semibold', design: 'rounded' })]} />
        </VStack>
        <Spacer />
        <Button systemImage="xmark" label="Hide" target="live-hide" modifiers={[buttonStyle('bordered'), font({ size: 14, weight: 'semibold' })]} />
      </HStack>
    ),
  };
}

export { addUserInteractionListener, widgetsDirectory } from 'expo-widgets';

export const nextUpWidget = createWidget<NextUpProps & Partial<OrbFiles>>('NextUp', NextUp);
export const liveActivity = createLiveActivity<LiveProps>('BudgeNow', Live);
