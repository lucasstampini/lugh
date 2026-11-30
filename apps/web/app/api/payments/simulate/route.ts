import { z } from "zod";
import { AbacatePayError, isTestMode } from "@/lib/abacatepay";
import { simulatePayment } from "@/lib/payments";
import { getSessionForUser } from "@/lib/sessions";
import { createClient } from "@/lib/supabase/server";

const bodySchema = z.object({ sessionId: z.uuid() });

const NOT_FOUND = "Sessão não encontrada";
const OUR_FAULT = "Não deu para simular o pagamento. O problema é do nosso lado.";

// POST /api/payments/simulate  { sessionId }
// Atalho do Modo Teste da AbacatePay (chave abc_dev_): paga o PIX da sessão sem dinheiro
// de verdade, para a demo. A confirmação segue o caminho real. Com chave de produção a
// rota não existe: responde 404.
export async function POST(request: Request) {
  if (!isTestMode()) {
    return Response.json({ error: NOT_FOUND }, { status: 404 });
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    json = null;
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return Response.json({ error: "Sessão inválida" }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return Response.json({ error: "Entre na sua conta para pagar a sessão." }, { status: 401 });
  }

  try {
    const session = await getSessionForUser(parsed.data.sessionId, user.id);
    // Só o candidato paga: para o entrevistador, a mesma resposta de sessão alheia.
    if (!session || session.role !== "candidate") {
      return Response.json({ error: NOT_FOUND }, { status: 404 });
    }

    const status = await simulatePayment(session.id);
    if (!status) {
      return Response.json({ error: NOT_FOUND }, { status: 404 });
    }
    return Response.json(status);
  } catch (error) {
    if (error instanceof AbacatePayError) {
      return Response.json(
        { error: "A AbacatePay não aceitou a simulação. Tente de novo em alguns segundos." },
        { status: 502 },
      );
    }
    return Response.json({ error: OUR_FAULT }, { status: 500 });
  }
}
