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

interface ClaimableEvent {
  __echoSwipeClaimedAxis?: 'x' | 'y';
}

function hasHorizontalScrollableAncestor(
  target: HTMLElement | null,
  boundary: HTMLElement | null,
): boolean {
  let node = target;
  while (node && node !== boundary) {
    if (node.dataset && node.dataset.swipeIgnore !== undefined) return true;
    const style = window.getComputedStyle(node);
    const overflowX = style.overflowX;
    if (
      (overflowX === 'auto' || overflowX === 'scroll') &&
      node.scrollWidth > node.clientWidth + 4
    ) {
      return true;
    }
    node = node.parentElement;
  }
  return false;
}

/**
 * Mobile-first native-feel swipe gesture composable:
 * - Uses genuine non-passive `touchmove` (`{ passive: false }`) on mobile WebView/Android/iOS
 *   so Android WebView NEVER aborts slow horizontal swipes with `pointercancel`.
 * - Uses `mousedown` + window `mousemove/mouseup` for desktop browser preview.
 * - Tracks instantaneous release velocity (last ~80ms) + natural thumb angle tolerance.
 */
export function useSwipeGesture(options: SwipeGestureOptions = {}) {
  const axis = options.axis ?? 'x';
  const threshold = options.threshold ?? 42;
  const velocityThreshold = options.velocityThreshold ?? 0.22;
  const maxOffset = options.maxOffset ?? 130;
  const ignoreSelector = options.ignoreSelector ?? DEFAULT_IGNORE;

  const offset = ref(0);
  const isDragging = ref(false);
  const isSettling = ref(false);
  const swipeDirection = ref<-1 | 0 | 1>(0);
  const didSwipe = ref(false);

  let active = false;
  let activeMode: 'touch' | 'mouse' | null = null;
  let activeTouchId: number | null = null;
  let boundEl: HTMLElement | null = null;
  let lastTouchEndAt = 0;

  let startX = 0;
  let startY = 0;
  let lastX = 0;
  let lastY = 0;
  let prevSampleDelta = 0;
  let prevSampleTime = 0;
  let currSampleDelta = 0;
  let currSampleTime = 0;
  let lockedAxis: 'x' | 'y' | null = null;

  let settleTimer: ReturnType<typeof setTimeout> | null = null;
  let swipeResetTimer: ReturnType<typeof setTimeout> | null = null;

  function applyDamping(raw: number): number {
    const canPos = options.canSwipePositive ? options.canSwipePositive() : true;
    const canNeg = options.canSwipeNegative ? options.canSwipeNegative() : true;

    if ((raw > 0 && !canPos) || (raw < 0 && !canNeg)) {
      return Math.sign(raw) * Math.min(28, Math.pow(Math.abs(raw), 0.72) * 0.55);
    }

    const abs = Math.abs(raw);
    if (abs <= maxOffset) return raw;
    const extra = abs - maxOffset;
    return Math.sign(raw) * (maxOffset + extra * 0.25);
  }

  function clearTimers() {
    if (settleTimer) {
      clearTimeout(settleTimer);
      settleTimer = null;
    }
  }

  function detachActiveListeners() {
    if (boundEl) {
      boundEl.removeEventListener('touchmove', onNativeTouchMove);
      boundEl.removeEventListener('touchend', onNativeTouchEnd);
      boundEl.removeEventListener('touchcancel', onNativeTouchCancel);
      boundEl = null;
    }
    window.removeEventListener('mousemove', onWindowMouseMove);
    window.removeEventListener('mouseup', onWindowMouseUp);
  }

  function startSession(
    mode: 'touch' | 'mouse',
    clientX: number,
    clientY: number,
    target: HTMLElement | null,
    currentTarget: HTMLElement | null,
  ): boolean {
    if (options.disabled?.()) return false;
    if (target?.closest(ignoreSelector)) return false;
    if (axis === 'x' && hasHorizontalScrollableAncestor(target, currentTarget)) return false;

    clearTimers();
    detachActiveListeners();

    active = true;
    activeMode = mode;
    startX = clientX;
    startY = clientY;
    lastX = clientX;
    lastY = clientY;
    const now = performance.now();
    prevSampleDelta = 0;
    prevSampleTime = now;
    currSampleDelta = 0;
    currSampleTime = now;
    lockedAxis = null;
    isDragging.value = false;
    isSettling.value = false;
    didSwipe.value = false;
    offset.value = 0;
    swipeDirection.value = 0;
    return true;
  }

  function updateMove(clientX: number, clientY: number, nativeEvent: Event) {
    if (!active) return;

    const claimable = nativeEvent as unknown as ClaimableEvent;
    if (claimable.__echoSwipeClaimedAxis === axis && !lockedAxis) {
      // A nested inner swipe handler on the same axis already claimed this gesture
      cancelWithoutTrigger();
      return;
    }

    lastX = clientX;
    lastY = clientY;
    const dx = clientX - startX;
    const dy = clientY - startY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (!lockedAxis) {
      if (absX < 6 && absY < 6) return;
      if (axis === 'x') {
        // Natural thumb-friendly angle tolerance (~48 deg): horizontal wins unless clearly vertical
        if (absX >= absY * 0.88) {
          lockedAxis = 'x';
          isDragging.value = true;
        } else {
          cancelWithoutTrigger();
          return;
        }
      } else {
        if (absY >= absX * 1.05) {
          // For downward-only dismiss gestures, release immediately if user scrolls upward
          if (dy < 0 && options.canSwipeNegative && !options.canSwipeNegative()) {
            cancelWithoutTrigger();
            return;
          }
          lockedAxis = 'y';
          isDragging.value = true;
        } else {
          cancelWithoutTrigger();
          return;
        }
      }
    }

    // Claim axis and block native scroll hijack so slow drags stay 100% smooth on Android WebView
    claimable.__echoSwipeClaimedAxis = axis;
    if (nativeEvent.cancelable) {
      nativeEvent.preventDefault();
    }

    const rawDelta = axis === 'x' ? dx : dy;
    const now = performance.now();
    if (now - currSampleTime >= 16) {
      prevSampleDelta = currSampleDelta;
      prevSampleTime = currSampleTime;
      currSampleDelta = rawDelta;
      currSampleTime = now;
    }

    offset.value = applyDamping(rawDelta);
    swipeDirection.value = rawDelta > 4 ? 1 : rawDelta < -4 ? -1 : 0;

    if (Math.abs(rawDelta) > 8) {
      didSwipe.value = true;
    }
  }

  function cancelWithoutTrigger() {
    detachActiveListeners();
    active = false;
    activeMode = null;
    activeTouchId = null;
    lockedAxis = null;
    isDragging.value = false;
    offset.value = 0;
    swipeDirection.value = 0;
  }

  function finishSession(endX: number, endY: number) {
    if (!active) return;

    const wasDragging = isDragging.value;
    const rawDelta = axis === 'x' ? endX - startX : endY - startY;
    const now = performance.now();
    // Instantaneous release velocity over recent movement window (~16-120ms)
    const dt = Math.max(12, now - prevSampleTime);
    const instVelocity = Math.abs(rawDelta - prevSampleDelta) / dt;
    const sameDirAsRecent =
      Math.sign(rawDelta - prevSampleDelta) === Math.sign(rawDelta) ||
      Math.abs(rawDelta - prevSampleDelta) < 2;

    detachActiveListeners();
    active = false;
    activeMode = null;
    activeTouchId = null;
    lockedAxis = null;
    isDragging.value = false;

    if (wasDragging) {
      const triggered =
        Math.abs(rawDelta) >= threshold ||
        (sameDirAsRecent && Math.abs(rawDelta) >= 18 && instVelocity >= velocityThreshold);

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
      }, 150);
    }
  }

  function findActiveTouch(list: TouchList): Touch | null {
    for (let i = 0; i < list.length; i++) {
      if (list[i].identifier === activeTouchId) return list[i];
    }
    return null;
  }

  function onNativeTouchMove(e: TouchEvent) {
    if (!active || activeMode !== 'touch') return;
    const t = findActiveTouch(e.touches);
    if (!t) return;
    updateMove(t.clientX, t.clientY, e);
  }

  function onNativeTouchEnd(e: TouchEvent) {
    if (!active || activeMode !== 'touch') return;
    const t = findActiveTouch(e.changedTouches);
    if (!t) return;
    lastTouchEndAt = performance.now();
    finishSession(t.clientX, t.clientY);
  }

  function onNativeTouchCancel() {
    if (!active || activeMode !== 'touch') return;
    lastTouchEndAt = performance.now();
    // Even if WebView cancels, evaluate last known drag distance so user swipe isn't dropped!
    finishSession(lastX, lastY);
  }

  function onTouchStart(e: TouchEvent) {
    if (e.touches.length !== 1) {
      if (active) cancelWithoutTrigger();
      return;
    }
    const t = e.touches[0];
    const currentTarget = e.currentTarget as HTMLElement | null;
    if (!startSession('touch', t.clientX, t.clientY, e.target as HTMLElement | null, currentTarget)) {
      return;
    }
    activeTouchId = t.identifier;
    if (currentTarget) {
      boundEl = currentTarget;
      // Non-passive touchmove is REQUIRED on Android WebView to reliably prevent scroll hijacking!
      currentTarget.addEventListener('touchmove', onNativeTouchMove, { passive: false });
      currentTarget.addEventListener('touchend', onNativeTouchEnd, { passive: true });
      currentTarget.addEventListener('touchcancel', onNativeTouchCancel, { passive: true });
    }
  }

  function onWindowMouseMove(e: MouseEvent) {
    if (!active || activeMode !== 'mouse') return;
    updateMove(e.clientX, e.clientY, e);
  }

  function onWindowMouseUp(e: MouseEvent) {
    if (!active || activeMode !== 'mouse') return;
    finishSession(e.clientX, e.clientY);
  }

  function onMouseDown(e: MouseEvent) {
    if (e.button !== 0) return;
    // Ignore synthesized mouse events right after touch interaction
    if (performance.now() - lastTouchEndAt < 500) return;
    if (
      !startSession(
        'mouse',
        e.clientX,
        e.clientY,
        e.target as HTMLElement | null,
        e.currentTarget as HTMLElement | null,
      )
    ) {
      return;
    }
    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', onWindowMouseUp);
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
      onTouchstart: onTouchStart,
      onMousedown: onMouseDown,
      onClickCapture,
    },
  };
}
