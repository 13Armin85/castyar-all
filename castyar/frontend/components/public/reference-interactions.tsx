"use client";
import { useEffect } from "react";
export function ReferenceInteractions() {
  useEffect(() => {
    const change = (e: Event) => {
      const target = e.target;
      if (target instanceof HTMLSelectElement) {
        const form = target.closest<HTMLFormElement>(
          "form[data-reference-filters]",
        );
        if (form) form.requestSubmit();
      }
    };
    document.addEventListener("change", change);
    return () => document.removeEventListener("change", change);
  }, []);
  return null;
}
