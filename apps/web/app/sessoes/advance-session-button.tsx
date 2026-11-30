"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { advanceSessionNow } from "./actions";

// Atalho do Modo Teste: traz o início da sessão para agora, para a sala abrir na hora.
export function AdvanceSessionButton({ sessionId }: { sessionId: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="flex flex-col items-center gap-1.5">
      <Button
        type="button"
        variant="outline"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await advanceSessionNow(sessionId);
            setError(result.error);
          })
        }
        className="h-12 px-5"
      >
        {pending ? "Adiantando..." : "Adiantar sessão"}
      </Button>
      {error ? (
        <span role="alert" className="text-destructive max-w-[24ch] text-center font-mono text-xs">
          {error}
        </span>
      ) : null}
    </div>
  );
}
