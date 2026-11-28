import type { ReactNode } from "react";

/** Stands in for the body while it is hidden (spam/marketing) or not decided yet. */
export function HiddenBody({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted">
      {children}
    </div>
  );
}
