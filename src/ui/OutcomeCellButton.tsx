import { useCallback, useEffect, useRef } from 'react';
import type { ButtonHTMLAttributes } from 'react';

interface Props extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'onPointerDown'> {
  revision: number;
  onTap: () => void;
  onHold: () => void;
}

/** Native clicks remain the only tap action; a hold never also becomes a win. */
export function OutcomeCellButton({ revision, onTap, onHold, disabled, ...props }: Props) {
  const callbacks = useRef({ onTap, onHold });
  callbacks.current = { onTap, onHold };
  const pending = useRef<{
    pointerId: number;
    x: number;
    y: number;
    button: HTMLButtonElement;
  } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const suppressClick = useRef(false);

  const clearTimer = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
  }, []);
  const cancel = useCallback(() => {
    if (pending.current) suppressClick.current = true;
    clearTimer();
    pending.current = null;
  }, [clearTimer]);
  useEffect(() => {
    const secondPointer = (event: PointerEvent) => {
      if (pending.current && event.pointerId !== pending.current.pointerId) cancel();
    };
    const move = (event: PointerEvent) => {
      const gesture = pending.current;
      if (gesture?.pointerId === event.pointerId
        && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 10) cancel();
    };
    const release = (event: PointerEvent) => {
      const gesture = pending.current;
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      const bounds = gesture.button.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right
        || event.clientY < bounds.top || event.clientY > bounds.bottom) suppressClick.current = true;
      clearTimer();
      pending.current = null;
    };
    const pointerCancel = (event: PointerEvent) => {
      if (pending.current?.pointerId === event.pointerId) cancel();
    };
    const scroll = cancel;
    window.addEventListener('pointerdown', secondPointer, true);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', pointerCancel, true);
    window.addEventListener('scroll', scroll, true);
    window.addEventListener('blur', scroll);
    return () => {
      cancel();
      window.removeEventListener('pointerdown', secondPointer, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', pointerCancel, true);
      window.removeEventListener('scroll', scroll, true);
      window.removeEventListener('blur', scroll);
    };
  }, [cancel, clearTimer]);

  useEffect(() => {
    cancel();
  }, [revision, disabled, cancel]);

  return (
    <button
      {...props}
      type="button"
      disabled={disabled}
      onPointerDown={(event) => {
        if (disabled) return;
        if (!event.isPrimary || event.button !== 0) {
          cancel();
          suppressClick.current = true;
          return;
        }
        cancel();
        suppressClick.current = false;
        pending.current = {
          pointerId: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          button: event.currentTarget,
        };
        timer.current = window.setTimeout(() => {
          timer.current = undefined;
          if (!pending.current) return;
          suppressClick.current = true;
          callbacks.current.onHold();
        }, 500);
      }}
      onLostPointerCapture={() => cancel()}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          cancel();
          suppressClick.current = false;
        }
      }}
      onClick={(event) => {
        if (suppressClick.current && event.detail !== 0) {
          suppressClick.current = false;
          event.preventDefault();
          return;
        }
        suppressClick.current = false;
        callbacks.current.onTap();
      }}
    />
  );
}
