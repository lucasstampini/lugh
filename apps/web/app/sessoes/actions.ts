"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isTestMode } from "@/lib/abacatepay";
import { advanceSession, getSessionForUser } from "@/lib/sessions";
import { createClient } from "@/lib/supabase/server";

export type AdvanceState = { error: string | null };

const NOT_FOUND = "Sessão não encontrada.";
const OUR_FAULT = "Não deu para adiantar a sessão. O problema é do nosso lado.";

// Atalho do Modo Teste da AbacatePay, para a demo: traz o início da sessão para agora.
// Server Action é um endpoint público: Modo Teste, login, participação e status são
// conferidos aqui, não importa o que a tela mostrou.
export async function advanceSessionNow(sessionId: string): Promise<AdvanceState> {
  const parsed = z.uuid().safeParse(sessionId);
  if (!isTestMode() || !parsed.success) {
    return { error: NOT_FOUND };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { error: NOT_FOUND };
  }

  try {
    // Candidato ou entrevistador da sessão. Sessão inexistente ou alheia: a mesma resposta.
    const session = await getSessionForUser(parsed.data, user.id);
    if (!session) {
      return { error: NOT_FOUND };
    }

    const result = await advanceSession(session.id);
    if (result === "conflict") {
      return { error: "Outra sessão ativa ocupa este horário." };
    }
    if (result === "unavailable") {
      return { error: "Só dá para adiantar sessão confirmada." };
    }
  } catch {
    return { error: OUR_FAULT };
  }

  revalidatePath("/sessoes");
  revalidatePath("/painel");
  return { error: null };
}
