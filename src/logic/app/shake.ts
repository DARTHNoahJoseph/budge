/**
 * Shake to undo (iOS's own gesture). Two strong jolts (acceleration ≥ 2.2 g) within 600 ms are a shake;
 * then it rests for 1.5 s so one shake asks once. Pure: feed it accelerometer samples (in g) and times.
 */
const THRESHOLD = 2.2;
const WINDOW_MS = 600;
const REST_MS = 1500;
/** Samples this close together belong to one swing, not two jolts. */
const SAME_SWING_MS = 120;

export function createShakeDetector() {
  let lastJolt = -Infinity;
  let restUntil = -Infinity;
  return {
    sample(a: { x: number; y: number; z: number }, t: number): boolean {
      if (t < restUntil) return false;
      if (Math.hypot(a.x, a.y, a.z) < THRESHOLD) return false;
      if (t - lastJolt < SAME_SWING_MS) return false;
      if (t - lastJolt <= WINDOW_MS) {
        lastJolt = -Infinity;
        restUntil = t + REST_MS;
        return true;
      }
      lastJolt = t;
      return false;
    },
  };
}
