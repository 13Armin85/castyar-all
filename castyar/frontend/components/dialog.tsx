"use client";
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
const stack: symbol[] = [];
const subscribe = () => () => {};
export function Dialog({
  id,
  open,
  onClose,
  busy = false,
  wrapClass = "",
  className = "modal",
  labelledBy,
  describedBy,
  closeAttribute,
  as = "div",
  step,
  children,
}: {
  id: string;
  open: boolean;
  onClose: () => void;
  busy?: boolean;
  wrapClass?: string;
  className?: string;
  labelledBy: string;
  describedBy?: string;
  closeAttribute: string;
  as?: "div" | "section";
  step?: number;
  children: ReactNode;
}) {
  const mounted = useSyncExternalStore(
      subscribe,
      () => true,
      () => false,
    ),
    ref = useRef<HTMLElement | null>(null),
    wrap = useRef<HTMLDivElement | null>(null),
    close = useRef(onClose),
    isBusy = useRef(busy);
  useEffect(() => {
    close.current = onClose;
    isBusy.current = busy;
  }, [onClose, busy]);
  useEffect(() => {
    if (!open || !mounted) return;
    const viewport = window.visualViewport;
    const update = () => {
      const height = viewport?.height || window.innerHeight;
      wrap.current?.style.setProperty(
        "--dialog-viewport-height",
        `${height}px`,
      );
      wrap.current?.style.setProperty(
        "--dialog-viewport-top",
        `${viewport?.offsetTop || 0}px`,
      );
      wrap.current?.toggleAttribute("data-compact-viewport", height < 500);
    };
    update();
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    return () => {
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [open, mounted]);
  useEffect(() => {
    if (!open || !mounted) return;
    const token = Symbol(id),
      previous = document.activeElement as HTMLElement | null;
    stack.push(token);
    document.body.classList.add("locked");
    const frame = requestAnimationFrame(() => {
      (
        ref.current?.querySelector<HTMLElement>("button:not([disabled])") ||
        ref.current
      )?.focus();
    });
    const keydown = (event: KeyboardEvent) => {
      if (stack.at(-1) !== token || !ref.current) return;
      if (
        event.target instanceof window.Element &&
        event.target.closest("[popover]:popover-open")
      )
        return;
      if (
        event.key === "Escape" &&
        ref.current.querySelector("[popover]:popover-open")
      )
        return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!isBusy.current) close.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = [
        ...ref.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]',
        ),
      ].filter((el) => el.getClientRects().length);
      const first = focusable[0],
        last = focusable.at(-1);
      if (!first) return;
      if (
        event.shiftKey &&
        (document.activeElement === first ||
          !ref.current.contains(document.activeElement))
      ) {
        event.preventDefault();
        last?.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === last ||
          !ref.current.contains(document.activeElement))
      ) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", keydown, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", keydown, true);
      const i = stack.indexOf(token);
      if (i >= 0) stack.splice(i, 1);
      if (!stack.length) document.body.classList.remove("locked");
      if (previous?.isConnected) previous.focus();
    };
  }, [open, mounted, id]);
  useEffect(() => {
    if (open && step) ref.current?.focus();
  }, [step, open]);
  if (!mounted) return null;
  const Element = as;
  return createPortal(
    <div
      ref={wrap}
      className={`modal-wrap ${wrapClass}${open ? " open" : ""}`}
      id={id}
      aria-hidden={!open}
      inert={!open}
    >
      <div
        className="drawer-scrim"
        {...{ [closeAttribute]: "" }}
        onClick={() => {
          if (!busy) onClose();
        }}
      />
      <Element
        ref={(node) => {
          ref.current = node;
        }}
        className={className}
        data-step={step}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        tabIndex={as === "section" ? -1 : undefined}
      >
        {children}
      </Element>
    </div>,
    document.body,
  );
}
