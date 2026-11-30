/**
 * Testes de advanceSession (lib/sessions.ts)
 *
 * O que cobre: o atalho da demo que traz o início de uma sessão confirmada para agora.
 * O banco é simulado.
 *
 * Por que importa: o atalho escreve em sessions com a service role. Ele só pode mexer em
 * sessão confirmada, tem de manter a duração e não pode passar por cima da trava de
 * double booking.
 *
 * Rodar só este arquivo: npx vitest run lib/sessions.test.ts
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { advanceSession } from "./sessions";

type Result = { data?: unknown; error?: { code?: string; message: string } | null };

const mocks = vi.hoisted(() => ({ select: vi.fn(), update: vi.fn() }));

let updated: { values: Record<string, unknown>; filters: Record<string, unknown> } | null = null;

// Imitação mínima do query builder do Supabase para a leitura e o update da sessão.
function from() {
  const filters: Record<string, unknown> = {};
  let values: Record<string, unknown> | null = null;
  const chain = {
    select: () => chain,
    update: (next: Record<string, unknown>) => {
      values = next;
      return chain;
    },
    eq: (column: string, value: unknown) => {
      filters[column] = value;
      return chain;
    },
    maybeSingle: async (): Promise<Result> => mocks.select(),
    then: (resolve: (value: Result) => unknown, reject: (reason: unknown) => unknown) => {
      updated = { values: values ?? {}, filters };
      return Promise.resolve(mocks.update()).then(resolve, reject);
    },
  };
  return chain;
}

vi.mock("@/lib/supabase/server", () => ({
  createAdminClient: () => ({ from }),
  createClient: vi.fn(),
}));

const SESSION_ID = "0b8f6c1e-4a57-4d0b-9c58-2f1f4f3f7a10";
const NOW = new Date("2026-11-30T15:00:00.000Z");
// Sessão de 1 hora, marcada para dois dias depois.
const scheduled = { starts_at: "2026-12-02T21:00:00.000Z", ends_at: "2026-12-02T22:00:00.000Z" };

beforeEach(() => {
  vi.clearAllMocks();
  updated = null;
  mocks.select.mockResolvedValue({ data: scheduled, error: null });
  mocks.update.mockResolvedValue({ data: [{ id: SESSION_ID }], error: null });
});

describe("advanceSession", () => {
  it("traz o início para agora e mantém a duração, só em sessão confirmada", async () => {
    await expect(advanceSession(SESSION_ID, NOW)).resolves.toBe("advanced");

    expect(updated).toEqual({
      values: { starts_at: "2026-11-30T15:00:00.000Z", ends_at: "2026-11-30T16:00:00.000Z" },
      filters: { id: SESSION_ID, status: "scheduled" },
    });
  });

  it("não mexe em sessão que não está confirmada", async () => {
    mocks.select.mockResolvedValue({ data: null, error: null });

    await expect(advanceSession(SESSION_ID, NOW)).resolves.toBe("unavailable");
    expect(updated).toBeNull();
  });

  it("devolve unavailable quando o status mudou entre a leitura e o update", async () => {
    mocks.update.mockResolvedValue({ data: [], error: null });

    await expect(advanceSession(SESSION_ID, NOW)).resolves.toBe("unavailable");
  });

  it("avisa quando outra sessão ativa ocupa o horário de agora", async () => {
    mocks.update.mockResolvedValue({ data: null, error: { code: "23P01", message: "overlap" } });

    await expect(advanceSession(SESSION_ID, NOW)).resolves.toBe("conflict");
  });

  it("lança erro quando o banco falha", async () => {
    mocks.update.mockResolvedValue({ data: null, error: { code: "08006", message: "down" } });

    await expect(advanceSession(SESSION_ID, NOW)).rejects.toThrow("Falha ao adiantar a sessão");
  });
});
