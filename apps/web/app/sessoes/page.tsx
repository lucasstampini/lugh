import { CircleCheck } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SiteHeader } from "@/components/site-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { isTestMode } from "@/lib/abacatepay";
import { canSendFeedback } from "@/lib/feedback";
import { formatSessionDate } from "@/lib/format-session-date";
import { initials } from "@/lib/initials";
import { expireUnpaidSessions, PAYMENT_WINDOW_MINUTES } from "@/lib/payments";
import { ROOM_OPENS_BEFORE_MINUTES, roomAccess } from "@/lib/room/session";
import { closeMissedSessions } from "@/lib/sessions";
import { createClient } from "@/lib/supabase/server";
import { AdvanceSessionButton } from "./advance-session-button";

export const instant = false;

const SESSION_TYPE_LABELS: Record<string, string> = {
  coding: "código ao vivo",
  system_design: "system design",
  behavioral: "comportamental",
};

const STATUS_LABELS: Record<string, string> = {
  pending_payment: "aguardando pagamento",
  scheduled: "confirmada",
  in_progress: "em andamento",
  awaiting_feedback: "aguardando feedback",
  completed: "realizada",
  expired: "expirada",
  canceled: "cancelada",
  no_show: "não compareceu",
};

// Amarelo: está valendo. Azul claro: aconteceu. Tracejado: parada ou sem efeito.
const STATUS_CHIP_CLASS: Record<string, string> = {
  scheduled: "bg-primary text-ink",
  in_progress: "bg-primary text-ink",
  awaiting_feedback: "bg-accent",
  completed: "bg-accent",
};
const STATUS_CHIP_FALLBACK = "border-dashed";

const UPCOMING_STATUSES = new Set([
  "pending_payment",
  "scheduled",
  "in_progress",
  "awaiting_feedback",
]);

const ROOM_STATUSES = new Set(["scheduled", "in_progress"]);

type SessionRowData = {
  id: string;
  candidate_id: string;
  interviewer_id: string;
  starts_at: string;
  ends_at: string;
  type: string;
  status: string;
  candidate_notes: string | null;
};

const H2 = "font-heading text-[22px] font-bold";

export default async function SessionsPage({ searchParams }: PageProps<"/sessoes">) {
  const { agendada } = await searchParams;
  const bookedId = Array.isArray(agendada) ? agendada[0] : agendada;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }
  const userId = user.id;

  // Sem cron: quem passou do prazo de pagamento vira "expirada" e quem chegou ao fim do
  // horário sem os dois na sala vira "não compareceu", antes de a lista ser lida. As duas
  // marcações e a leitura do perfil não dependem uma da outra: saem juntas.
  const [, , { data: profile }] = await Promise.all([
    expireUnpaidSessions(),
    closeMissedSessions(),
    supabase.from("profiles").select("role").eq("id", userId).single(),
  ]);

  // Sem filtro: RLS já só devolve sessão onde o usuário logado é o
  // candidate_id ou o interviewer_id.
  const { data: sessions, error } = await supabase
    .from("sessions")
    .select("id, candidate_id, interviewer_id, starts_at, ends_at, type, status, candidate_notes")
    .order("starts_at", { ascending: false });

  const isInterviewer = profile?.role === "interviewer";
  // Modo Teste da AbacatePay: mostra o atalho de adiantar a sessão, para a demo.
  const canAdvance = isTestMode();

  // Nome dos dois lados de cada sessão. profiles não tem leitura pública, então
  // o nome do candidato (e o do entrevistador) sai pela função, que só responde
  // para quem participa da sessão. Se ela falhar, a lista segue com o rótulo genérico.
  const sessionIds = (sessions ?? []).map((s) => s.id);

  const { data: participantNames } = sessionIds.length
    ? await supabase.rpc("session_participant_names", { session_ids: sessionIds })
    : { data: [] };

  const namesBySessionId = new Map((participantNames ?? []).map((p) => [p.session_id, p]));

  // Próximas em ordem de data (a mais perto primeiro); passadas da mais recente.
  const upcoming = (sessions ?? []).filter((s) => UPCOMING_STATUSES.has(s.status)).reverse();
  const past = (sessions ?? []).filter((s) => !UPCOMING_STATUSES.has(s.status));

  // Sessão recém-agendada (?agendada=<id>). RLS garante que só entra aqui uma
  // sessão do próprio usuário.
  // O aviso só vale para sessão confirmada: com o PIX pendente ela ainda não está agendada.
  const justBooked = bookedId
    ? (sessions ?? []).find((s) => s.id === bookedId && s.status === "scheduled")
    : undefined;
  const justBookedDate = justBooked ? formatSessionDate(justBooked.starts_at) : null;

  function SessionRow({ session, muted }: { session: SessionRowData; muted?: boolean }) {
    const isCandidate = session.candidate_id === userId;
    const names = namesBySessionId.get(session.id);
    const title = isCandidate
      ? names?.interviewer_name?.trim() || "Entrevistador"
      : names?.candidate_name?.trim() || "Candidato";
    const { day, time } = formatSessionDate(session.starts_at);
    const access = roomAccess(session.starts_at, session.ends_at);

    return (
      <li
        className={`bg-card flex flex-wrap items-center gap-x-[18px] gap-y-3.5 rounded-2xl border-[1.5px] p-4 ${
          muted ? "border-border-dashed" : "border-border pop"
        } ${session.id === justBooked?.id ? "bg-accent" : ""}`}
      >
        <div className="bg-secondary w-24 shrink-0 rounded-[10px] px-2 py-2.5 text-center font-mono">
          <div className="text-muted-foreground text-xs">{day}</div>
          <div className="text-[22px] leading-[1.2] font-bold">{time}</div>
        </div>
        <span
          aria-hidden="true"
          className="edge bg-accent flex size-[52px] shrink-0 items-center justify-center rounded-full font-mono text-sm font-bold"
        >
          {initials(title)}
        </span>
        <div className="min-w-0 flex-[1_1_220px]">
          <p className="text-[17px] font-extrabold break-words">{title}</p>
          {session.candidate_notes ? (
            <p className="text-muted-foreground line-clamp-2 text-sm break-words">
              {session.candidate_notes}
            </p>
          ) : null}
          <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-xs">
            <span className="edge rounded-[7px] px-2 py-0.5">
              {SESSION_TYPE_LABELS[session.type] ?? session.type}
            </span>
            <span
              className={`edge rounded-[7px] px-2 py-0.5 font-bold ${
                STATUS_CHIP_CLASS[session.status] ?? STATUS_CHIP_FALLBACK
              }`}
            >
              {STATUS_LABELS[session.status] ?? session.status}
            </span>
          </div>
        </div>

        {/* Antes da sala: sessão em andamento com o horário vencido já pede o feedback. */}
        {!isCandidate && canSendFeedback(session.status, session.ends_at) ? (
          <Link
            href={`/sessoes/${session.id}/feedback`}
            className={buttonVariants({ className: "h-12 px-5" })}
          >
            Preencher feedback
          </Link>
        ) : session.status === "pending_payment" ? (
          isCandidate ? (
            <div className="flex flex-col items-center gap-1.5">
              <Link
                href={`/agendar/${session.interviewer_id}?pagar=${session.id}`}
                aria-describedby={`pagar-${session.id}`}
                className={buttonVariants({ className: "h-12 px-5" })}
              >
                Pagar com PIX
              </Link>
              <span id={`pagar-${session.id}`} className="text-muted-foreground font-mono text-xs">
                reserva de {PAYMENT_WINDOW_MINUTES} min
              </span>
            </div>
          ) : null
        ) : ROOM_STATUSES.has(session.status) ? (
          access === "open" ? (
            <Link
              href={`/sala/${session.id}`}
              className={buttonVariants({ className: "h-12 px-5" })}
            >
              Entrar na sala
            </Link>
          ) : (
            <div className="flex flex-wrap items-start gap-3">
              {canAdvance && session.status === "scheduled" && access === "early" ? (
                <AdvanceSessionButton sessionId={session.id} />
              ) : null}
              <div className="flex flex-col items-center gap-1.5">
                <Button
                  type="button"
                  disabled
                  aria-describedby={`sala-${session.id}`}
                  className="h-12 px-5"
                >
                  Entrar na sala
                </Button>
                <span
                  id={`sala-${session.id}`}
                  className="text-muted-foreground font-mono text-xs"
                >
                  {access === "early"
                    ? `abre ${ROOM_OPENS_BEFORE_MINUTES} min antes`
                    : "horário encerrado"}
                </span>
              </div>
            </div>
          )
        ) : session.status === "completed" ? (
          <Link
            href={`/sessoes/${session.id}/resultado`}
            className={buttonVariants({ variant: "outline", className: "h-12 px-5" })}
          >
            {isCandidate ? "Ver resultado" : "Ver feedback"}
          </Link>
        ) : null}
      </li>
    );
  }

  const hasSessions = (sessions ?? []).length > 0;

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />

      {/* Faixa de topo azul, a mesma da landing e da área de
          entrevistadores. */}
      <section
        className="edge-b bg-brand-deep text-white"
        style={{
          backgroundImage: "radial-gradient(rgba(255,255,255,0.16) 1.4px, transparent 1.4px)",
          backgroundSize: "26px 26px",
        }}
      >
        <div className="mx-auto box-border flex w-full max-w-[1120px] flex-wrap items-end justify-between gap-x-8 gap-y-4 px-[clamp(20px,5vw,48px)] py-[clamp(28px,4vw,52px)]">
          <div className="flex flex-col gap-2">
            <span className="font-mono text-[13px] font-bold text-white/80">
              {"// "}
              {isInterviewer ? "entrevistador" : "candidato"}
            </span>
            <h1 className="font-heading text-[clamp(30px,3.4vw,44px)] leading-[1.05] font-extrabold tracking-[-0.02em]">
              Minhas sessões
            </h1>
            <p className="text-sm text-white/80">
              {isInterviewer
                ? "Tudo que você vai conduzir e o que já aconteceu."
                : "Tudo que você marcou e o feedback de cada sessão."}
            </p>
          </div>

          <Link
            href={isInterviewer ? "/painel" : "/entrevistadores"}
            className={buttonVariants({ className: "h-12 px-5" })}
          >
            {isInterviewer ? "Abrir horários" : "Agendar nova sessão"}
          </Link>
        </div>
      </section>

      <main className="bg-secondary flex-1">
        <div className="mx-auto box-border flex w-full max-w-[1120px] flex-col gap-8 px-[clamp(20px,5vw,48px)] pt-[clamp(24px,4vw,48px)] pb-[72px]">

        {justBooked && justBookedDate ? (
          <div role="status" className="edge bg-accent flex items-start gap-3 rounded-xl px-4 py-3.5">
            <CircleCheck
              aria-hidden="true"
              size={20}
              strokeWidth={2.4}
              className="text-brand-deep mt-0.5 shrink-0"
            />
            <div>
              <p className="font-extrabold">Pagamento confirmado, sessão agendada</p>
              <p className="text-muted-foreground text-sm">
                {justBookedDate.day} · {justBookedDate.time}, horário de Brasília. A sala abre{" "}
                {ROOM_OPENS_BEFORE_MINUTES} minutos antes.
              </p>
            </div>
          </div>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="edge flex flex-col items-start gap-3.5 rounded-2xl px-6 py-[clamp(28px,5vw,56px)]"
          >
            <h2 className="font-heading text-[26px] leading-tight font-bold">
              Não deu para carregar suas sessões
            </h2>
            <p className="text-muted-foreground max-w-[52ch]">
              O problema é do nosso lado. Tente de novo em alguns segundos.
            </p>
            <Link href="/sessoes" className={buttonVariants({ className: "h-12 px-5" })}>
              Tentar de novo
            </Link>
          </div>
        ) : !hasSessions ? (
          <div className="pop edge-dashed flex flex-col items-start gap-3.5 rounded-2xl px-6 py-[clamp(28px,5vw,56px)]">
            <h2 className="font-heading text-[26px] leading-tight font-bold">
              {isInterviewer
                ? "Ninguém agendou com você ainda"
                : "Você ainda não agendou nenhuma sessão"}
            </h2>
            <p className="text-muted-foreground max-w-[52ch]">
              {isInterviewer
                ? "As sessões aparecem aqui quando um candidato agenda um dos seus horários. Confira se há horários abertos no painel."
                : "Escolha um entrevistador e um horário. A sessão aparece aqui depois que você agenda."}
            </p>
            <Link
              href={isInterviewer ? "/painel" : "/entrevistadores"}
              className={buttonVariants({ className: "h-12 px-5" })}
            >
              {isInterviewer ? "Abrir horários no painel" : "Encontrar um entrevistador"}
            </Link>
          </div>
        ) : (
          <>
            <section className="flex flex-col gap-3">
              <div className="flex items-baseline gap-2.5">
                <h2 className={H2}>Próximas</h2>
                <span className="text-muted-foreground font-mono text-[13px]">{upcoming.length}</span>
              </div>
              {upcoming.length > 0 ? (
                <ul className="flex flex-col gap-3">
                  {upcoming.map((session) => (
                    <SessionRow key={session.id} session={session} />
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground">Nenhuma sessão marcada no momento.</p>
              )}
            </section>

            {past.length > 0 ? (
              <section className="flex flex-col gap-3">
                <div className="flex items-baseline gap-2.5">
                  <h2 className={H2}>Passadas</h2>
                  <span className="text-muted-foreground font-mono text-[13px]">{past.length}</span>
                </div>
                <ul className="flex flex-col gap-3">
                  {past.map((session) => (
                    <SessionRow key={session.id} session={session} muted />
                  ))}
                </ul>
              </section>
            ) : null}
          </>
        )}
        </div>
      </main>
    </div>
  );
}
