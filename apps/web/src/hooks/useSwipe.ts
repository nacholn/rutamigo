'use client';

import { useCallback, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { haptic } from '@/lib/haptics';

/** Movement before the gesture decides it is horizontal (or gives the scroll back). */
export const SWIPE_SLOP_PX = 10;
/** A click this soon after a swipe belongs to the swipe (swallowed). */
export const SWIPE_CLICK_WINDOW_MS = 400;

export interface SwipeOptions {
  /** Swiping towards the right (finger moves right) past the threshold. */
  onSwipeRight?: () => void;
  /** Swiping towards the left past the threshold. */
  onSwipeLeft?: () => void;
  /** Distance that triggers the action: px, or a fraction (0–1) of the element's width. */
  threshold: number;
  /** The element never moves further than this (px). Default: 1.4 × threshold. */
  max?: number;
  enabled?: boolean;
}

export interface SwipeState {
  /** Current horizontal offset (px; positive = right). */
  offset: number;
  dragging: boolean;
  /** Past the threshold: releasing now triggers the action. */
  armed: boolean;
  handlers: {
    onPointerDown: (e: PointerEvent<HTMLElement>) => void;
    onPointerMove: (e: PointerEvent<HTMLElement>) => void;
    onPointerUp: (e: PointerEvent<HTMLElement>) => void;
    onPointerCancel: () => void;
    /** Swallows the click that follows a swipe (rows are links). */
    onClickCapture: (e: MouseEvent<HTMLElement>) => void;
  };
}

/**
 * Horizontal swipe on touch (UI_PATTERNS.md, "Acciones al deslizar"; CHAT_UX.md, "Interacciones").
 * Only touch and pen: the mouse uses menus. The gesture waits for SWIPE_SLOP_PX and gives
 * vertical movement back to the scroll (the element should have `touch-action: pan-y`).
 * A light haptic tick when the threshold is crossed; the action runs on release.
 */
export function useSwipe({ onSwipeRight, onSwipeLeft, threshold, max, enabled = true }: SwipeOptions): SwipeState {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; y: number; id: number; width: number; mode: 'pending' | 'swipe' | 'scroll' } | null>(null);
  const armedRef = useRef(false);
  /** When the last swipe ended: only the click right after it is swallowed. */
  const swipedAt = useRef(0);
  const [armed, setArmed] = useState(false);

  const limit = useCallback(
    (width: number) => {
      const px = threshold <= 1 ? threshold * width : threshold;
      return { px, max: max ?? px * 1.4 };
    },
    [threshold, max]
  );

  const reset = () => {
    start.current = null;
    armedRef.current = false;
    setArmed(false);
    setDragging(false);
    setOffset(0);
  };

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if (!enabled || (e.pointerType !== 'touch' && e.pointerType !== 'pen')) return;
    swipedAt.current = 0;
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, width: e.currentTarget.offsetWidth || 320, mode: 'pending' };
  };

  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId || s.mode === 'scroll') return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (s.mode === 'pending') {
      if (Math.abs(dy) > SWIPE_SLOP_PX && Math.abs(dy) >= Math.abs(dx)) {
        s.mode = 'scroll';
        return;
      }
      if (Math.abs(dx) <= SWIPE_SLOP_PX) return;
      s.mode = 'swipe';
      setDragging(true);
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
    const allowed = (dx > 0 && onSwipeRight) || (dx < 0 && onSwipeLeft);
    const { px, max: cap } = limit(s.width);
    const next = allowed ? Math.max(-cap, Math.min(cap, dx)) : 0;
    setOffset(next);
    const isArmed = Math.abs(next) >= px;
    if (isArmed !== armedRef.current) {
      armedRef.current = isArmed;
      setArmed(isArmed);
      if (isArmed) haptic('light');
    }
  };

  const onPointerUp = (e: PointerEvent<HTMLElement>) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    if (s.mode === 'swipe') {
      swipedAt.current = Date.now();
      if (armedRef.current) {
        if (offset > 0) onSwipeRight?.();
        else if (offset < 0) onSwipeLeft?.();
      }
    }
    reset();
  };

  // Some browsers fire a click after a swipe, others do not: only one that follows right after
  // counts as part of the gesture; a later, real tap must go through.
  const onClickCapture = (e: MouseEvent<HTMLElement>) => {
    if (!swipedAt.current) return;
    const recent = Date.now() - swipedAt.current < SWIPE_CLICK_WINDOW_MS;
    swipedAt.current = 0;
    if (!recent) return;
    e.preventDefault();
    e.stopPropagation();
  };

  return { offset, dragging, armed, handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: reset, onClickCapture } };
}
