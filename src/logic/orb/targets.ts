/**
 * Places the orb can be dropped on (Things' Magic Plus: drag the + to where the new thing belongs). A page adds a
 * resolver while it's in front; dropping the orb asks each in turn, and the first that takes the point acts. If none
 * does, the orb simply moves there. Pure.
 */
type Point = { x: number; y: number };
export type DropResolver = (p: Point) => Promise<(() => void) | null>;

export function createDropTargets() {
  const list: DropResolver[] = [];
  return {
    add(r: DropResolver): () => void {
      list.push(r);
      return () => {
        const i = list.indexOf(r);
        if (i >= 0) list.splice(i, 1);
      };
    },
    /** True when a place took the drop. */
    async drop(p: Point): Promise<boolean> {
      for (const r of [...list]) {
        try {
          const act = await r(p);
          if (act) {
            act();
            return true;
          }
        } catch {
          // a place that can't answer (gone, unmeasurable) is skipped
        }
      }
      return false;
    },
  };
}

export const orbTargets = createDropTargets();
