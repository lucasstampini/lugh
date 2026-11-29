import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { CandidateQuiz } from "./candidate-quiz";

export const instant = false;

// Questionário do candidato no mesmo desenho da escolha de papel: tela própria,
// centrada, sem lateral nem lista de etapas.
export default async function OnboardingCandidatoPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("name, terms_accepted_at")
    .eq("id", user.id)
    .single();

  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-6 py-16">
      <CandidateQuiz
        initialName={profile?.name ?? ""}
        needsTermsAcceptance={!profile?.terms_accepted_at}
      />
    </main>
  );
}
