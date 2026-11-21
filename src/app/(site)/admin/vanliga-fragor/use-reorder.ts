"use client";

import { useOptimistic, useState, useTransition, type DragEvent } from "react";
import type { FormState } from "@/lib/form";

/**
 * En lista som sorteras genom att dra raderna eller med pilknappar – samma
 * mönster som styrelsegrupperna och felanmälningarnas kategorier. Pilarna
 * finns för att HTML5-drag inte fungerar på pekskärm och inte går att nå med
 * tangentbordet.
 *
 * Den nya ordningen syns direkt (useOptimistic) och sparas med save. Går
 * sparningen fel faller listan tillbaka till serverns ordning av sig själv.
 */
export function useReorder<T extends { id: string }>(
  items: T[],
  save: (orderedIds: string[]) => Promise<FormState>,
  onResult: (result: FormState) => void,
) {
  const [optimistic, setOptimistic] = useOptimistic(items);
  const [pending, startTransition] = useTransition();
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  function commit(next: T[]) {
    startTransition(async () => {
      setOptimistic(next);
      onResult(await save(next.map((item) => item.id)));
    });
  }

  function moveTo(fromId: string, toId: string) {
    const from = optimistic.findIndex((item) => item.id === fromId);
    const to = optimistic.findIndex((item) => item.id === toId);
    if (from < 0 || to < 0 || from === to) return;
    const next = [...optimistic];
    const [row] = next.splice(from, 1);
    next.splice(to, 0, row);
    commit(next);
  }

  /** Flyttar raden ett steg upp (-1) eller ned (1). */
  function step(id: string, delta: -1 | 1) {
    const from = optimistic.findIndex((item) => item.id === id);
    const target = optimistic[from + delta];
    if (from < 0 || !target) return;
    moveTo(id, target.id);
  }

  /** Attributen som gör en rad dragbar inom just den här listan. */
  function dragProps(id: string) {
    return {
      draggable: !pending,
      onDragStart: (e: DragEvent<HTMLElement>) => {
        setDragId(id);
        e.dataTransfer.effectAllowed = "move";
        // Firefox påbörjar inget drag utan data.
        e.dataTransfer.setData("text/plain", id);
      },
      onDragEnd: () => {
        setDragId(null);
        setOverId(null);
      },
      onDragOver: (e: DragEvent<HTMLElement>) => {
        // Bara rader från samma lista – en fråga dras inte till en annan kategori.
        if (!dragId) return;
        e.preventDefault();
        if (overId !== id) setOverId(id);
      },
      onDragLeave: () => setOverId((current) => (current === id ? null : current)),
      onDrop: (e: DragEvent<HTMLElement>) => {
        if (!dragId) return;
        e.preventDefault();
        setOverId(null);
        moveTo(dragId, id);
      },
    };
  }

  return {
    items: optimistic,
    pending,
    step,
    dragProps,
    isDragging: (id: string) => dragId === id,
    isOver: (id: string) => overId === id && dragId !== null && dragId !== id,
  };
}
