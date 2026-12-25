import AuditWorkspace from "@/components/audit-workspace";

export default function Home() {
  return (
    <main className="min-h-screen bg-slate-50 px-5 py-12 text-slate-950 sm:px-8 sm:py-16">
      <div className="mx-auto max-w-3xl">
        <header className="mb-8">
          <p className="mb-3 text-sm font-semibold uppercase tracking-[0.18em] text-emerald-700">
            Локальный MVP
          </p>
          <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">SEO Agent</h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-slate-600 sm:text-lg">
            Запустите аудит сайта, чтобы подготовить данные для будущего SEO-отчёта.
          </p>
        </header>
        <AuditWorkspace />
      </div>
    </main>
  );
}
