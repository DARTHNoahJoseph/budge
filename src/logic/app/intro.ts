/** Budge 2's introduction: learn by doing, six short steps (founder, 2026-10-10). */
import { CHARACTER } from '../../design/palette';

export type IntroStep = 'hello' | 'idea' | 'space' | 'orb' | 'checkin' | 'day' | 'day+touches';

/** Touches are only asked about when there's a reason on screen: the first idea had a time. */
export function introSteps(s: { firstHasTime: boolean }): IntroStep[] {
  return ['hello', 'idea', 'space', 'orb', 'checkin', s.firstHasTime ? 'day+touches' : 'day'];
}

export const SPACE_SUGGESTIONS: readonly { name: string; color: string }[] = [
  { name: 'Work', color: CHARACTER.hudge },
  { name: 'Home', color: CHARACTER.nudge },
  { name: 'Health', color: CHARACTER.mudge },
];
