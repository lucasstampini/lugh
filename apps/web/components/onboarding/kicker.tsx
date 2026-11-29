import type { ReactNode } from "react";

// Rótulo acima do título nas telas centradas do onboarding: o mesmo filete azul
// com texto em caixa alta da tela de escolha de papel.
export function OnboardingKicker({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-2.5">
      <span aria-hidden="true" className="bg-brand-deep h-2 w-8 rounded-full" />
      <span className="text-brand-deep text-sm font-extrabold tracking-[0.08em] uppercase">
        {children}
      </span>
    </div>
  );
}
