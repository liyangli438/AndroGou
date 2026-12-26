import { ref } from 'vue';

export interface SwipeGestureOptions {
  axis?: 'x' | 'y';
  threshold?: number;
  velocityThreshold?: number;
  maxOffset?: number;
  canSwipeNegative?: () => boolean;
  canSwipePositive?: () => boolean;
  onSwipeNegative?: () => void;
  onSwipePositive?: () => void;
  disabled?: () => boolean;
  ignoreSelector?: string;
}

const DEFAULT_IGNORE =
  'input, textarea, select, [contenteditable="true"], [data-swipe-ignore]';

function hasHorizontalScrollableAncestor(target: HTMLElement | null, boundary: HTMLElement | null): boolean {
  let node = target;
  while (node && node !== boundary) {
    if (node.dataset && node.dataset.swipeIgnore !== undefined) return true;
    const style = window.getComputedStyle(node);
    const overflowX = style.overflowX;
    if ((overflowX === 'auto' || overflowX === 'scroll') && node.scrollWidth > node.clientWidth + 4) {
      return true;
    }
    node = node.parentElement;
  }
  return false;
}

export function useSwipeGesture(options: SwipeGestureOptions = {}) {
  const axis = options.axis ?? 'x';
  const threshold = options.threshold ?? 54;
  const velocityThreshold = options.velocityThreshold ?? 0.35;
  const maxOffset = options.maxOffset ?? 120;
  const ignoreSelector = options.ignoreSelector ?? DEFAULT_IGNORE;

  const offset = ref(0);
  const isDragging = ref(false);
  const isSettling = ref(false);
  const swipeDirection = ref<-1 | 0 | 1>(0);
  const didSwipe = ref(false);

  let pointerId: number | null = null;
  let capturedEl: HTMLElement | null = null;
  let startX = 0;
  let startY = 0;
  let startTime = 0;
  let lockedAxis: 'x' | 'y' | null = null;
  let active = false;
  let settleTimer: ReturnType<typeof setTimeout> | null = null;
  let swipeResetTimer: ReturnType<typeof setTimeout> | null = null;

  function applyDamping(raw: number): number {
    const canPos = options.canSwipePositive ? options.canSwipePositive() : true;
    const canNeg = options.canSwipeNegative ? options.canSwipeNegative() : true;

    if ((raw > 0 && !canPos) || (raw < 0 && !canNeg)) {
      // Soft rubber-band resistance at boundaries
      return Math.sign(raw) * Math.min(28, Math.pow(Math.abs(raw), 0.72) * 0.55);
    }

    const abs = Math.abs(raw);
    if (abs <= maxOffset) return raw;
    const extra = abs - maxOffset;
    return Math.sign(raw) * (maxOffset + extra * 0.22);
  }

  function clearTimers() {
    if (settleTimer) {
      clearTimeout(settleTimer);
      settleTimer = null;
    }
  }

  function onPointerDown(e: PointerEvent) {
    if (options.disabled?.()) return;
    // Only primary mouse button or touch/pen
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const target = e.target as HTMLElement | null;
    const currentTarget = e.currentTarget as HTMLElement | null;

    if (target?.closest(ignoreSelector)) return;
    if (axis === 'x' && hasHorizontalScrollableAncestor(target, currentTarget)) return;

    clearTimers();
    pointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    startTime = performance.now();
    lockedAxis = null;
    active = true;
    isDragging.value = false;
    isSettling.value = false;
    didSwipe.value = false;
    offset.value = 0;
    swipeDirection.value = 0;
  }

  function onPointerMove(e: PointerEvent) {
    if (!active || e.pointerId !== pointerId) return;

    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (!lockedAxis) {
      if (absX < 8 && absY < 8) return;
      if (axis === 'x') {
        if (absX > absY * 1.18) {
          lockedAxis = 'x';
          isDragging.value = true;
          const el = e.currentTarget as HTMLElement | null;
          if (el?.setPointerCapture) {
            try {
              el.setPointerCapture(e.pointerId);
              capturedEl = el;
            } catch {
              // ignore synthetic pointer capture errors
            }
          }
        } else {
          // Vertical scroll wins — release gesture cleanly
          active = false;
          pointerId = null;
          return;
        }
      } else {
        if (absY > absX * 1.18) {
          lockedAxis = 'y';
          isDragging.value = true;
          const el = e.currentTarget as HTMLElement | null;
          if (el?.setPointerCapture) {
            try {
              el.setPointerCapture(e.pointerId);
              capturedEl = el;
            } catch {
              // ignore
            }
          }
        } else {
          active = false;
          pointerId = null;
          return;
        }
      }
    }

    const rawDelta = axis === 'x' ? dx : dy;
    // For vertical dismiss gestures, allow only downward if negative isn't enabled
    const damped = applyDamping(rawDelta);
    offset.value = damped;
    swipeDirection.value = rawDelta > 4 ? 1 : rawDelta < -4 ? -1 : 0;

    if (Math.abs(rawDelta) > 10) {
      didSwipe.value = true;
      if (e.cancelable) e.preventDefault();
    }
  }

  function finishGesture(e?: PointerEvent) {
    if (!active) return;
    if (e && pointerId !== null && e.pointerId !== pointerId) return;

    const wasDragging = isDragging.value;
    const rawDelta = e
      ? axis === 'x'
        ? e.clientX - startX
        : e.clientY - startY
      : offset.value;
    const elapsed = Math.max(1, performance.now() - startTime);
    const velocity = Math.abs(rawDelta) / elapsed;

    if (capturedEl && pointerId !== null) {
      try {
        if (capturedEl.hasPointerCapture?.(pointerId)) {
          capturedEl.releasePointerCapture(pointerId);
        }
      } catch {
        // ignore
      }
      capturedEl = null;
    }

    active = false;
    pointerId = null;
    lockedAxis = null;
    isDragging.value = false;

    if (wasDragging) {
      const triggered =
        Math.abs(rawDelta) >= threshold ||
        (Math.abs(rawDelta) >= 26 && velocity >= velocityThreshold);

      if (triggered) {
        if (rawDelta < 0 && (!options.canSwipeNegative || options.canSwipeNegative())) {
          options.onSwipeNegative?.();
        } else if (rawDelta > 0 && (!options.canSwipePositive || options.canSwipePositive())) {
          options.onSwipePositive?.();
        }
      }
    }

    isSettling.value = true;
    offset.value = 0;
    swipeDirection.value = 0;

    settleTimer = setTimeout(() => {
      isSettling.value = false;
    }, 280);

    if (didSwipe.value) {
      if (swipeResetTimer) clearTimeout(swipeResetTimer);
      swipeResetTimer = setTimeout(() => {
        didSwipe.value = false;
      }, 120);
    }
  }

  function onClickCapture(e: MouseEvent) {
    if (didSwipe.value) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  return {
    offset,
    isDragging,
    isSettling,
    swipeDirection,
    didSwipe,
    handlers: {
      onPointerdown: onPointerDown,
      onPointermove: onPointerMove,
      onPointerup: finishGesture,
      onPointercancel: finishGesture,
      onLostpointercapture: finishGesture,
      onClickCapture,
    },
  };
}
