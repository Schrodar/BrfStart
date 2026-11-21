"use client";

import { useEffect, useState } from "react";
import { FormSuccess } from "@/components/ui";

/**
 * Kvittot efter att en fråga sparats i formuläret. Formuläret skickar hit med
 * ?sparad=<id>. Adressen städas direkt, så att kvittot inte kommer tillbaka
 * när sidan laddas om.
 */
export function SavedNotice({ message }: { message: string }) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  if (!visible) return null;
  return (
    <div role="status" className="flex items-start gap-2">
      <div className="flex-1">
        <FormSuccess>{message}</FormSuccess>
      </div>
      <button
        type="button"
        onClick={() => setVisible(false)}
        aria-label="Stäng meddelandet"
        className="rounded px-2 py-1.5 text-lg leading-none text-muted hover:bg-black/5 hover:text-foreground"
      >
        ×
      </button>
    </div>
  );
}
