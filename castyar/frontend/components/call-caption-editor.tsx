"use client";
import { useEffect, useRef, useState } from "react";
import type { Media } from "@/lib/types";
import { Icon } from "./icon";
export function CallCaptionEditor({
  item,
  anchor,
  onSave,
  onClose,
}: {
  item: Media;
  anchor: HTMLElement;
  onSave: (title: string) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(item.projectTitle || ""),
    form = useRef<HTMLFormElement>(null),
    input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const node = form.current;
    if (!node) return;
    node.showPopover();
    const position = () => {
      if (!anchor.isConnected) {
        onClose();
        return;
      }
      const rect =
          anchor.closest(".thumb")?.getBoundingClientRect() ||
          anchor.getBoundingClientRect(),
        body = anchor.closest(".cf-scroll")?.getBoundingClientRect(),
        box = node.getBoundingClientRect();
      if (body && (rect.bottom < body.top || rect.top > body.bottom)) {
        onClose();
        return;
      }
      const top = rect.top - box.height - 8;
      node.style.left =
        Math.max(
          12,
          Math.min(rect.right - box.width, window.innerWidth - box.width - 12),
        ) + "px";
      node.style.top =
        Math.max(
          12,
          Math.min(
            top >= 12 ? top : rect.bottom + 8,
            window.innerHeight - box.height - 12,
          ),
        ) + "px";
    };
    position();
    input.current?.focus();
    window.addEventListener("scroll", position, true);
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("scroll", position, true);
      window.removeEventListener("resize", onClose);
      if (node.matches(":popover-open")) node.hidePopover();
      if (anchor.isConnected) anchor.focus();
    };
  }, [anchor, onClose]);
  return (
    <form
      ref={form}
      className="skill-project-popover cf-title-popover"
      id="callMediaEditor"
      popover="auto"
      role="dialog"
      aria-labelledby="callMediaLabel"
      onKeyDown={(e) => {
        if (e.key === "Tab") {
          const nodes = [
              ...e.currentTarget.querySelectorAll<HTMLElement>("button,input"),
            ],
            first = nodes[0],
            last = nodes.at(-1);
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last?.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first?.focus();
          }
        }
      }}
      onToggle={(e) => {
        if ((e.nativeEvent as ToggleEvent).newState === "closed") onClose();
      }}
      onSubmit={(e) => {
        e.preventDefault();
        onSave(title.trim());
        onClose();
      }}
    >
      <div className="project-editor-head">
        <label id="callMediaLabel" htmlFor="callMediaName">
          عنوان تصویر یا ویدئو
        </label>
        <button
          type="button"
          className="icon-btn"
          id="closeProjectEditor"
          aria-label="بستن ویرایش عنوان تصویر یا ویدئو"
          onClick={onClose}
        >
          <Icon name="x" />
        </button>
      </div>
      <input
        ref={input}
        className="input"
        id="callMediaName"
        placeholder="عنوان تصویر یا ویدئو"
        maxLength={80}
        autoComplete="off"
        data-testid="input-project-name"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <button type="submit" className="btn" data-testid="save-project-name">
        <Icon name="check" />
        ثبت عنوان
      </button>
    </form>
  );
}
