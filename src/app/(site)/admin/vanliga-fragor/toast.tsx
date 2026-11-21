"use client";

import { useCallback, useRef, useState } from "react";
import type { FormState } from "@/lib/form";
import { cn } from "@/lib/utils";

interface ToastMessage {
  id: number;
  tone: "success" | "error";
  text: string;
}

/**
 * Kvittot efter en ändring som görs direkt i listan (publicera, flytta, ta
 * bort). Rutan ligger fast nederst, så att den syns även långt ned på sidan.
 * Fel ligger kvar längre än bekräftelser och stängs med krysset.
 */
export function useToast() {
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const dismiss = useCallback(() => {
    window.clearTimeout(timer.current);
    setToast(null);
  }, []);

  const notify = useCallback((result: FormState) => {
    const text = result.error ?? result.success;
    if (!text) return;
    const tone = result.error ? "error" : "success";
    window.clearTimeout(timer.current);
    setToast({ id: Date.now(), tone, text });
    timer.current = window.setTimeout(() => setToast(null), tone === "error" ? 10000 : 4500);
  }, []);

  return { toast, notify, dismiss };
}

export function Toast({
  toast,
  onDismiss,
}: {
  toast: ToastMessage | null;
  onDismiss: () => void;
}) {
  return (
    // Regionen finns alltid, så att skärmläsare läser upp varje nytt kvitto.
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex justify-center px-4"
    >
      {toast ? (
        <div
          key={toast.id}
          role={toast.tone === "error" ? "alert" : "status"}
          className={cn(
            "subnav-fade pointer-events-auto flex max-w-lg items-start gap-3 rounded-xl px-4 py-3 text-sm shadow-lg ring-1",
            toast.tone === "success"
              ? "bg-emerald-800 text-white ring-emerald-900/20"
              : "bg-red-700 text-white ring-red-900/20",
          )}
        >
          <span aria-hidden="true" className="mt-px font-bold">
            {toast.tone === "success" ? "✓" : "!"}
          </span>
          <span className="flex-1">{toast.text}</span>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Stäng meddelandet"
            className="-my-1 -mr-1 rounded px-1.5 text-lg leading-none text-white/80 hover:bg-white/10 hover:text-white"
          >
            ×
          </button>
        </div>
      ) : null}
    </div>
  );
}
