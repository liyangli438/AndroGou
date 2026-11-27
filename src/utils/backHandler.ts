/**
 * Global LIFO Back-Button / Gesture Stack
 * Any modal, sheet, or nested overlay registers a close handler while open so
 * Android hardware back / edge-swipe gestures always dismiss the topmost layer first.
 */

interface BackEntry {
  id: number;
  handler: () => boolean;
}

let nextId = 1;
const stack: BackEntry[] = [];

export function registerBackHandler(handler: () => boolean): () => void {
  const id = nextId++;
  stack.push({ id, handler });
  return () => {
    const idx = stack.findIndex((item) => item.id === id);
    if (idx !== -1) {
      stack.splice(idx, 1);
    }
  };
}

export function dispatchBackStack(): boolean {
  for (let i = stack.length - 1; i >= 0; i--) {
    const entry = stack[i];
    try {
      if (entry.handler()) {
        return true;
      }
    } catch {
      // ignore handler error and continue down the stack
    }
  }
  return false;
}
