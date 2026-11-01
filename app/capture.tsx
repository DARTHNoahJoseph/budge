/**
 * Capture (hold the orb, the orb fan's + Idea, a Space chip the orb was dropped on, an empty calendar slot, a shared
 * thought): a new idea, opened as the folder itself — the same card, outline, title, habit/task button and tab rail
 * as every idea (founder, 2026-11-01: "maintain brand integrity"). It arrives with what it was caught with: the Space
 * (the one the orb was dropped on, else the one Home is showing), the calendar's day and time, a shared thought as its
 * words ("tomorrow 5pm @Gym" read into a time and Spaces). Everything else is set on the card
 * (src/folder/FolderCardView.tsx, `fresh`); closed untouched, it leaves no trace.
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useStore } from '../src/data/StoreProvider';
import type { ScheduleInput } from '../src/data/store';
import { parseCapture } from '../src/logic/capture/parse';
import { FolderCardView, type Presets } from '../src/folder/FolderCardView';

const KEY = 'capture';

export default function Capture() {
  const store = useStore();
  const router = useRouter();
  const params = useLocalSearchParams<{ date?: string; start?: string; end?: string; space?: string }>();
  const [made, setMade] = useState<{ id: string; presets: Presets } | null>(null);
  const started = useRef(false);

  // Made once as the card opens (an effect, so a re-render never makes a second one).
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const s = store.getState();
    const fromCalendar: ScheduleInput | null =
      params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) && params.start
        ? {
            recur: 'once', days: [], date: params.date, startMinute: Number(params.start),
            durationMinutes: params.end ? Math.max(15, Number(params.end) - Number(params.start)) : null,
          }
        : null;
    const homeSpace = s.kv['home.space'] || null;
    const preset = params.space && s.spaces[params.space] ? [params.space] : homeSpace && s.spaces[homeSpace] ? [homeSpace] : [];
    // A shared thought waits as the capture draft: its words, read like Capture always read them.
    const thought = (s.drafts[KEY] ?? '').trim();
    const list = Object.values(s.spaces).sort((a, b) => a.position - b.position);
    const parsed = thought ? parseCapture(thought, new Date(), list) : null;
    const f = store.captureFolder({
      title: parsed ? parsed.title || thought : '',
      spaceIds: [...new Set([...preset, ...(parsed?.spaceIds ?? [])])],
      schedule: parsed?.schedule ?? fromCalendar,
      clearDraft: KEY,
    });
    if (!f) {
      router.back();
      return;
    }
    const after = store.getState();
    // What it arrived with only counts as "something added" if it came from the words.
    setMade({
      id: f.id,
      presets: {
        spaceIds: preset,
        scheduleIds: parsed?.schedule ? [] : Object.values(after.schedules).filter((x) => x.folderId === f.id).map((x) => x.id),
      },
    });
  }, [store, router, params.date, params.start, params.end, params.space]);

  if (!made) return <View style={{ flex: 1 }} />;
  return <FolderCardView id={made.id} fresh={made.presets} />;
}
