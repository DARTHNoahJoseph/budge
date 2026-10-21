/**
 * The folder card with no tab open: a row for each part with its current value ("Judge" in its color, "SoHarlem",
 * "Wed · 7–11pm", "4 notes"); tapping a row opens that tab. Below, Delete folder in red — it needs a double tap: the
 * first shows "Tap again to delete" for 3 s (light haptic), a second inside that time deletes. VoiceOver: one
 * activation and a confirm.
 */
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, View } from 'react-native';
import { haptic } from '../design/haptics';
import { FONTS } from '../design/type';
import { SPACE } from '../design/space';
import { Pressable, Text, useTheme } from '../ui';
import type { OverviewValues } from '../logic/folder/overview';
import { TABS, type FolderTab } from './TabRail';
import { S } from '../strings';

/** How long the first tap on Delete waits for the second. */
export const DELETE_WINDOW_MS = 3000;

export function Overview({ values, urgencyColor, onOpen, onDelete, extra }: {
  values: OverviewValues;
  urgencyColor: string | null;
  onOpen: (tab: FolderTab) => void;
  onDelete: () => void;
  /** Anything else the folder offers, above Delete (e.g. Save as template). */
  extra?: React.ReactNode;
}) {
  const { p } = useTheme();
  const [armed, setArmed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const pressDelete = async () => {
    if (await AccessibilityInfo.isScreenReaderEnabled().catch(() => false)) {
      Alert.alert(S.card.deleteAsk, S.card.deleteAskBody, [
        { text: S.cancel, style: 'cancel' },
        { text: S.delete, style: 'destructive', onPress: onDelete },
      ]);
      return;
    }
    if (armed) {
      if (timer.current) clearTimeout(timer.current);
      setArmed(false);
      onDelete();
      return;
    }
    haptic('light');
    setArmed(true);
    timer.current = setTimeout(() => setArmed(false), DELETE_WINDOW_MS);
  };

  return (
    <View style={{ gap: SPACE.s }}>
      {TABS.map((t) => {
        const name = S.card.tabs[t.id];
        const value = values[t.id];
        return (
          <Pressable
            key={t.id}
            accessibilityLabel={S.card.tabLabel(name, value)}
            haptic="select"
            onPress={() => onOpen(t.id)}
            style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: SPACE.m, paddingVertical: 10, paddingHorizontal: SPACE.m, backgroundColor: p.ground, borderRadius: 12 }}
          >
            <Text variant="footnote" color="inkFaint">{name}</Text>
            <Text
              variant="subhead"
              style={{ fontFamily: FONTS.uiMedium, flexShrink: 1, textAlign: 'right', color: t.id === 'urgency' && urgencyColor ? urgencyColor : p.ink }}
            >
              {value}
            </Text>
          </Pressable>
        );
      })}
      {extra}
      <Pressable
        accessibilityLabel={armed ? S.card.tapAgain : S.card.deleteFolder}
        accessibilityHint={S.card.deleteHint}
        onPress={pressDelete}
        style={{ alignSelf: 'flex-start', marginTop: SPACE.s }}
      >
        <Text variant="headline" color="stop">{armed ? S.card.tapAgain : S.card.deleteFolder}</Text>
      </Pressable>
      <Text variant="caption" color="inkFaint">{S.card.deleteHint}</Text>
    </View>
  );
}
