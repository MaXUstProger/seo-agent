"use client";

import { useEffect, useState } from "react";
import type { AuditStage } from "@/lib/audit-types";

type InitialYandexStatus = "checking" | "connected" | "disconnected";
type DataSourcesProps = { stage: AuditStage; hasStarted: boolean };

const screamingFrogStatuses = {
  idle: { label: "Не запущен", tone: "bg-slate-100 text-slate-700" },
  crawling: { label: "Сканирование...", tone: "bg-sky-50 text-sky-800" },
  completed: { label: "Завершено", tone: "bg-emerald-50 text-emerald-800" },
  error: { label: "Ошибка", tone: "bg-red-50 text-red-800" },
};

const yandexStatuses = {
  checking: { label: "Проверка...", tone: "bg-sky-50 text-sky-800" },
  connected: { label: "Подключен", tone: "bg-emerald-50 text-emerald-800" },
  disconnected: { label: "Не подключен", tone: "bg-amber-50 text-amber-800" },
  waiting: { label: "Ожидает", tone: "bg-slate-100 text-slate-700" },
  loading: { label: "Получение данных", tone: "bg-sky-50 text-sky-800" },
  completed: { label: "Завершено", tone: "bg-emerald-50 text-emerald-800" },
  unavailable: { label: "Недоступен", tone: "bg-amber-50 text-amber-800" },
};

const aiStatuses = {
  waiting: { label: "Ожидает данных", tone: "bg-sky-50 text-sky-800" },
  analyzing: { label: "Анализирует", tone: "bg-sky-50 text-sky-800" },
  completed: { label: "Завершено", tone: "bg-emerald-50 text-emerald-800" },
  "budget-limit": { label: "Лимит расходов достигнут", tone: "bg-amber-50 text-amber-800" },
  error: { label: "Ошибка", tone: "bg-red-50 text-red-800" },
};

export default function DataSources({ stage, hasStarted }: DataSourcesProps) {
  const [initialYandexStatus, setInitialYandexStatus] = useState<InitialYandexStatus>("checking");

  useEffect(() => {
    let active = true;
    async function checkConnection() {
      try {
        const response = await fetch("/api/yandex-webmaster/test");
        const data: unknown = await response.json();
        if (active) setInitialYandexStatus(response.ok && isConnectedResponse(data) ? "connected" : "disconnected");
      } catch {
        if (active) setInitialYandexStatus("disconnected");
      }
    }
    void checkConnection();
    return () => { active = false; };
  }, []);

  const screamingFrog = screamingFrogStatuses[hasStarted ? stage.screamingFrog : "idle"];
  const yandex = yandexStatuses[hasStarted ? stage.yandex : initialYandexStatus];
  const ai = aiStatuses[stage.ai];

  return (
    <section aria-labelledby="data-sources-heading" className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <h2 id="data-sources-heading" className="text-xl font-semibold">Источники данных</h2>
      <div className="mt-5 divide-y divide-slate-100">
        <SourceRow name="Screaming Frog" status={screamingFrog} loading={hasStarted && stage.screamingFrog === "crawling"} />
        <SourceRow name="Яндекс Вебмастер" status={yandex} loading={yandex.label === "Проверка..." || yandex.label === "Получение данных"} />
        <SourceRow name="AI-анализ" status={ai} loading={stage.ai === "analyzing"} />
      </div>
    </section>
  );
}

function SourceRow({ name, status, loading }: { name: string; status: { label: string; tone: string }; loading: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 py-4 first:pt-0 last:pb-0">
      <span className="font-medium text-slate-800">{name}</span>
      <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${status.tone}`}>
        {loading ? <span aria-hidden="true" className="size-3 animate-spin rounded-full border-2 border-current border-t-transparent" /> : null}
        {status.label}
      </span>
    </div>
  );
}

function isConnectedResponse(value: unknown): value is { connected: true } {
  return typeof value === "object" && value !== null && "connected" in value && value.connected === true;
}
