/**
 * The widget ("Budge 2 — Next") and the Live Activity, drawn by iOS with SwiftUI (Expo UI). Each layout carries the
 * 'widget' directive: Babel turns it into a string that runs inside the widget's own runtime, where the Expo UI
 * components and modifiers are globals — so a layout may use only those and its props (no helpers, no constants
 * from this file). What to show is worked out in the app: src/logic/widgets/glance.ts.
 * Only imported in a development build (src/widgets/useGlance.ts looks for expo-widgets first).
 */
import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { font, foregroundStyle, lineLimit, padding, widgetURL } from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, createWidget, type LiveActivityEnvironment, type WidgetEnvironment } from 'expo-widgets';
import type { NextUpProps } from '../logic/widgets/glance';

export type LiveProps = { title: string; phase: 'now' | 'leave'; leaveBy: string | null; start: number; end: number };

function NextUp(props: NextUpProps, env: WidgetEnvironment) {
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
        <Image systemName="circle.hexagongrid.fill" size={13} color="#1E8F76" />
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

function Live(props: LiveProps, _env: LiveActivityEnvironment) {
  'widget';
  const until = props.phase === 'now' ? new Date(props.end) : new Date(props.start);
  const label = props.phase === 'now' ? 'ends in' : props.leaveBy ? `Leave by ${props.leaveBy}` : 'starts in';
  return {
    banner: (
      <HStack spacing={10} modifiers={[padding({ all: 14 })]}>
        <Image systemName="circle.hexagongrid.fill" size={22} color="#1E8F76" />
        <VStack alignment="leading" spacing={2}>
          <Text modifiers={[font({ size: 16, weight: 'semibold' }), lineLimit(1)]}>{props.title}</Text>
          <Text modifiers={[font({ size: 13 }), foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>{label}</Text>
        </VStack>
        <Spacer />
        <Text timerInterval={{ lower: new Date(), upper: until }} countsDown modifiers={[font({ size: 22, weight: 'semibold', design: 'rounded' })]} />
      </HStack>
    ),
    compactLeading: <Image systemName="circle.hexagongrid.fill" size={14} color="#1E8F76" />,
    compactTrailing: <Text timerInterval={{ lower: new Date(), upper: until }} countsDown modifiers={[font({ size: 14, design: 'rounded' })]} />,
    minimal: <Image systemName="circle.hexagongrid.fill" size={14} color="#1E8F76" />,
    expandedLeading: <Image systemName="circle.hexagongrid.fill" size={22} color="#1E8F76" />,
    expandedCenter: <Text modifiers={[font({ size: 16, weight: 'semibold' }), lineLimit(1)]}>{props.title}</Text>,
    expandedTrailing: <Text timerInterval={{ lower: new Date(), upper: until }} countsDown modifiers={[font({ size: 18, design: 'rounded' })]} />,
    expandedBottom: <Text modifiers={[font({ size: 13 }), foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>{label}</Text>,
  };
}

export const nextUpWidget = createWidget<NextUpProps>('NextUp', NextUp);
export const liveActivity = createLiveActivity<LiveProps>('BudgeNow', Live);
