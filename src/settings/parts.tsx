/** Settings building blocks: a titled group, a switch row, a stepper row. */
import type { ReactNode } from 'react';
import { Switch, View } from 'react-native';
import { RADIUS, SPACE } from '../design/space';
import { haptic } from '../design/haptics';
import { Pressable, Text, useTheme } from '../ui';

export function Group({ title, help, children }: { title: string; help?: string; children: ReactNode }) {
  const { p } = useTheme();
  return (
    <View style={{ marginBottom: SPACE.xxl }}>
      <Text variant="footnote" color="inkSoft" style={{ marginBottom: SPACE.s }}>{title.toUpperCase()}</Text>
      <View style={{ backgroundColor: p.surface, borderRadius: RADIUS.m, overflow: 'hidden' }}>{children}</View>
      {help ? <Text variant="footnote" color="inkSoft" style={{ marginTop: SPACE.s }}>{help}</Text> : null}
    </View>
  );
}

export function Row({ children, first }: { children: ReactNode; first?: boolean }) {
  const { p } = useTheme();
  return (
    <View style={{ minHeight: 48, paddingHorizontal: SPACE.l, paddingVertical: SPACE.s, justifyContent: 'center', borderTopWidth: first ? 0 : 0.5, borderColor: p.line }}>
      {children}
    </View>
  );
}

/** `detail`: a status line under the label. */
export function SwitchRow({ label, value, onChange, first, detail }: { label: string; value: boolean; onChange: (v: boolean) => void; first?: boolean; detail?: string }) {
  const { p } = useTheme();
  return (
    <Row first={first}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        {detail ? (
          <View style={{ flex: 1 }}>
            <Text>{label}</Text>
            <Text variant="footnote" color="inkSoft">{detail}</Text>
          </View>
        ) : (
          <Text style={{ flex: 1 }}>{label}</Text>
        )}
        <Switch
          value={value}
          accessibilityLabel={label}
          trackColor={{ true: p.accentBright }}
          onValueChange={(v) => {
            haptic('select');
            onChange(v);
          }}
        />
      </View>
    </Row>
  );
}

export function StepperRow({ label, value, onMinus, onPlus, first }: { label: string; value: string; onMinus: () => void; onPlus: () => void; first?: boolean }) {
  const { p } = useTheme();
  const btn = (sym: string, on: () => void, a11y: string) => (
    <Pressable accessibilityLabel={`${label}, ${a11y}`} haptic="select" onPress={on} style={{ width: 44, alignItems: 'center' }}>
      <Text variant="title2" color="accentBright">{sym}</Text>
    </Pressable>
  );
  return (
    <Row first={first}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }} accessible={false}>
        <Text style={{ flex: 1 }}>{label}</Text>
        {btn('−', onMinus, 'earlier')}
        <Text variant="headline" style={{ minWidth: 76, textAlign: 'center' }} accessibilityLabel={`${label}: ${value}`}>{value}</Text>
        {btn('+', onPlus, 'later')}
      </View>
    </Row>
  );
}

export function ActionRow({ label, onPress, danger, first }: { label: string; onPress: () => void; danger?: boolean; first?: boolean }) {
  return (
    <Row first={first}>
      <Pressable accessibilityLabel={label} haptic={danger ? 'warning' : 'light'} onPress={onPress}>
        <Text color={danger ? 'stop' : 'accentBright'}>{label}</Text>
      </Pressable>
    </Row>
  );
}
