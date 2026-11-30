import Link from "next/link";
import { redirect } from "next/navigation";
import { Eyebrow } from "@/components/eyebrow";
import { SiteHeader } from "@/components/site-header";
import { formatPrice } from "@/lib/format-price";
import { WEEKDAY_LABELS } from "@/lib/interviewer-options";
import { formatSessionDate } from "@/lib/format-session-date";
import { CONTACT_EMAIL } from "@/lib/legal";
import { retryPendingPayouts, sumEarnings } from "@/lib/payments";
import { createClient } from "@/lib/supabase/server";
import { AddBlockForm } from "./add-block-form";
import { DeleteBlockButton } from "./delete-block-button";
import { PausedToggle } from "./paused-toggle";
import { PayoutForm } from "./payout-form";

export const instant = false;

type Status = "ativo" | "pausado" | "desativado";

const STATUS_COPY: Record<Status, { chip: string; title: string; text: string }> = {
  ativo: {
    chip: "border-border bg-primary text-ink",
    title: "Seu perfil está ativo",
    text: "Você aparece no marketplace e os candidatos podem agendar nos horários abertos abaixo.",
  },
  pausado: {
    chip: "border-border bg-card border-dashed",
    title: "Seu perfil está pausado",
    text: "Você não aparece no marketplace nem recebe novos agendamentos enquanto estiver pausado.",
  },
  desativado: {
    chip: "border-foreground bg-foreground text-background",
    title: "Seu perfil está desativado",
    text: "Seu perfil foi retirado do marketplace pela equipe do Lugh.",
  },
};

// weekday 0 = domingo, igual ao banco. A semana é exibida de segunda a domingo.
const WEEKDAY_SHORT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

const TEXT_LINK = "text-brand-deep inline-flex min-h-11 items-center font-bold underline";

function formatTime(time: string) {
  return time.slice(0, 5);
}

export default async function PainelPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const userId = user.id;

  // A próxima sessão que este entrevistador conduz (confirmada ou em andamento), com o
  // nome do candidato.
  async function loadNextSession() {
    const { data } = await supabase
      .from("sessions")
      .select("id, starts_at")
      .eq("interviewer_id", userId)
      .in("status", ["scheduled", "in_progress"])
      .gt("ends_at", new Date().toISOString())
      .order("starts_at")
      .limit(1);
    const session = data?.[0];
    if (!session) return null;

    const { data: names } = await supabase.rpc("session_participant_names", {
      session_ids: [session.id],
    });
    return {
      date: formatSessionDate(session.starts_at),
      candidateName: names?.[0]?.candidate_name?.trim() || "Candidato",
    };
  }

  // A RLS de payments devolve os pagamentos das sessões do usuário. Ele também pode ser
  // candidato em outras sessões, então só contam as que ele conduz. Se a leitura
  // falhar, os ganhos não aparecem (em vez de mostrar zero como se fosse verdade).
  async function loadEarnings() {
    // Repasse que falhou quando o feedback foi enviado: tenta de novo antes de somar.
    await retryPendingPayouts(userId);

    const { data } = await supabase
      .from("payments")
      .select("status, interviewer_share_cents, sessions!inner(interviewer_id)")
      .eq("sessions.interviewer_id", userId);
    return data ? sumEarnings(data) : null;
  }

  // As quatro leituras não dependem uma da outra: saem juntas, para o painel não esperar
  // uma ida ao banco de cada vez.
  const [{ data: interviewer }, { data: availability }, nextSession, earnings] = await Promise.all([
    supabase
      .from("interviewers")
      .select("active, paused, abacate_subaccount_id")
      .eq("profile_id", userId)
      .maybeSingle(),
    supabase
      .from("availability")
      .select("id, weekday, start_time, end_time")
      .eq("interviewer_id", userId)
      .order("weekday")
      .order("start_time"),
    loadNextSession(),
    loadEarnings(),
  ]);

  if (!interviewer) {
    redirect("/onboarding/entrevistador");
  }

  const nextSessionDate = nextSession?.date ?? null;
  const nextCandidateName = nextSession?.candidateName ?? "Candidato";

  const blocksByWeekday = new Map<
    number,
    { id: string; start_time: string; end_time: string }[]
  >();
  for (const block of availability ?? []) {
    const list = blocksByWeekday.get(block.weekday) ?? [];
    list.push(block);
    blocksByWeekday.set(block.weekday, list);
  }

  const status: Status = !interviewer.active
    ? "desativado"
    : interviewer.paused
      ? "pausado"
      : "ativo";
  const copy = STATUS_COPY[status];

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />

      <main className="mx-auto box-border flex w-full max-w-[1120px] flex-col gap-8 px-[clamp(20px,5vw,48px)] pt-[clamp(24px,4vw,48px)] pb-[72px]">
        <div className="flex flex-col gap-2">
          <Eyebrow>entrevistador</Eyebrow>
          <h1 className="font-heading text-[clamp(30px,3.4vw,44px)] leading-[1.05] font-extrabold tracking-[-0.02em]">
            Painel
          </h1>
        </div>

        <div className="flex flex-wrap gap-5">
          <section
            aria-label="Status do perfil"
            className="pop bg-secondary box-border flex min-w-0 flex-[1.5_1_420px] flex-col items-start gap-3.5 rounded-[18px] p-[clamp(18px,2.4vw,28px)]"
          >
            <span
              className={`inline-flex items-center gap-1.5 rounded-[7px] border-[1.5px] px-2 py-0.5 font-mono text-xs font-bold ${copy.chip}`}
            >
              <span
                aria-hidden="true"
                className={`size-2 rounded-full border-[1.5px] border-current ${
                  status === "ativo" ? "live bg-card" : ""
                }`}
              />
              status: {status}
            </span>
            <h2 className="font-heading text-[26px] leading-tight font-bold">{copy.title}</h2>
            <p className="text-muted-foreground max-w-[52ch]">
              {copy.text}
              {status === "desativado" ? (
                <>
                  {" "}
                  <a
                    href={`mailto:${CONTACT_EMAIL}`}
                    className="text-brand-deep font-bold underline underline-offset-2"
                  >
                    Fale com a gente
                  </a>{" "}
                  para reativar.
                </>
              ) : null}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-[18px] gap-y-2.5">
              {interviewer.active ? <PausedToggle paused={interviewer.paused} /> : null}
              <Link href={`/entrevistadores/${user.id}`} className={TEXT_LINK}>
                Ver perfil público
              </Link>
              <Link href="/painel/perfil" className={TEXT_LINK}>
                Editar perfil
              </Link>
            </div>
          </section>

          <section
            aria-label="Próxima sessão"
            className="pop edge bg-card box-border flex min-w-0 flex-[1_1_300px] flex-col gap-3.5 rounded-[18px] p-5 [animation-delay:.1s]"
          >
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="font-heading text-lg font-bold">Próxima sessão</h2>
              <Link href="/sessoes" className={`${TEXT_LINK} text-sm`}>
                Ver todas
              </Link>
            </div>
            <div className="flex items-center gap-3.5">
              <div
                className={`bg-secondary w-24 shrink-0 rounded-[10px] px-2 py-2.5 text-center font-mono ${
                  nextSessionDate ? "" : "text-muted-foreground"
                }`}
              >
                <div className="text-xs">{nextSessionDate?.day ?? "sem data"}</div>
                <div className="text-[22px] leading-[1.2] font-bold">
                  {nextSessionDate?.time ?? "--h"}
                </div>
              </div>
              {nextSessionDate ? (
                <p className="min-w-0 text-sm font-bold break-words">Com {nextCandidateName}</p>
              ) : (
                <p className="text-muted-foreground min-w-0 text-sm">
                  Nenhuma sessão marcada. Quando um candidato agendar, ela aparece aqui.
                </p>
              )}
            </div>
          </section>
        </div>

        <section className="flex flex-col gap-4">
          <div>
            <h2 className="font-heading text-[22px] font-bold">Recebimentos</h2>
            <p className="text-muted-foreground mt-1 max-w-[68ch] text-sm">
              {interviewer.abacate_subaccount_id
                ? "Sua parte de cada sessão é separada na hora em que o candidato paga o PIX."
                : "Cadastre seu documento para receber sua parte de cada sessão por PIX. Sem ele, o valor das sessões fica retido com o Lugh."}
            </p>
          </div>

          {earnings ? (
            <dl className="flex flex-wrap gap-x-10 gap-y-4">
              <div>
                <dt className="text-muted-foreground font-mono text-xs">a receber</dt>
                <dd className="font-heading text-[32px] leading-[1.1] font-extrabold tabular-nums">
                  {formatPrice(earnings.pendingCents)}
                </dd>
                <dd className="text-muted-foreground text-[13px]">liberado quando você envia o feedback</dd>
              </div>
              <div>
                <dt className="text-muted-foreground font-mono text-xs">recebido</dt>
                <dd className="font-heading text-[32px] leading-[1.1] font-extrabold tabular-nums">
                  {formatPrice(earnings.releasedCents)}
                </dd>
                <dd className="text-muted-foreground text-[13px]">já enviado para o seu PIX</dd>
              </div>
            </dl>
          ) : null}

          {interviewer.abacate_subaccount_id ? (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="border-border bg-accent rounded-[7px] border-[1.5px] px-2 py-0.5 font-mono text-xs font-bold">
                pix: documento cadastrado
              </span>
              <span className="text-muted-foreground text-sm">
                O repasse cai na chave PIX do seu CPF ou CNPJ.
              </span>
            </p>
          ) : (
            <PayoutForm />
          )}
        </section>

        <section className="flex flex-col gap-4">
          <div>
            <h2 className="font-heading text-[22px] font-bold">Disponibilidade</h2>
            <p className="text-muted-foreground mt-1 text-sm">
              Blocos que se repetem toda semana, no horário de Brasília, sempre em hora cheia. Os
              candidatos agendam dentro deles.
            </p>
          </div>

          <AddBlockForm />

          <ul className="border-border-dashed border-b-[1.5px] border-dashed">
            {WEEK_ORDER.map((weekday) => {
              const blocks = blocksByWeekday.get(weekday) ?? [];
              return (
                <li
                  key={weekday}
                  className="border-border-dashed flex flex-wrap items-center gap-x-3.5 gap-y-2 border-t-[1.5px] border-dashed py-3"
                >
                  <span className="w-11 shrink-0 font-mono text-[13px] font-bold">
                    {WEEKDAY_SHORT[weekday]}
                  </span>
                  {blocks.length === 0 ? (
                    <span className="text-muted-foreground flex min-h-11 items-center font-mono text-[13px]">
                      sem horários
                    </span>
                  ) : (
                    blocks.map((block) => (
                      <span
                        key={block.id}
                        className="edge bg-accent inline-flex h-11 items-center gap-1 rounded-[9px] pr-1 pl-3 font-mono text-[13px]"
                      >
                        {formatTime(block.start_time)} às {formatTime(block.end_time)}
                        <DeleteBlockButton
                          id={block.id}
                          description={`${WEEKDAY_LABELS[weekday].toLowerCase()}, ${formatTime(block.start_time)} às ${formatTime(block.end_time)}`}
                        />
                      </span>
                    ))
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </main>
    </div>
  );
}
