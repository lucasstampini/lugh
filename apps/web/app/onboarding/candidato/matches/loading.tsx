// Mesma estrutura da tela pronta, com três linhas no lugar dos entrevistadores.
export default function Loading() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-6 py-16">
      <div className="flex w-full max-w-[860px] flex-col gap-10">
        <p role="status" className="sr-only">
          Procurando quem combina com você…
        </p>
        <div className="flex flex-col items-center gap-4">
          <div className="bg-skeleton skeleton-pulse h-5 w-36 rounded" />
          <div className="bg-skeleton skeleton-pulse h-12 w-[min(100%,480px)] rounded" />
          <div className="bg-skeleton skeleton-pulse h-6 w-[min(100%,380px)] rounded" />
        </div>
        <div className="flex flex-col gap-4">
          {[0, 1, 2].map((row) => (
            <div key={row} className="bg-skeleton skeleton-pulse h-32 rounded-[20px]" />
          ))}
        </div>
      </div>
    </main>
  );
}
