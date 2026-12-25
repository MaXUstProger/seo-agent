"use client";

import { useState } from "react";
import AuditForm, { type AuditResponse } from "@/components/audit-form";
import AuditResult from "@/components/audit-result";
import DataSources from "@/components/data-sources";
import type { AuditStage } from "@/lib/audit-types";

const initialStage: AuditStage = { screamingFrog: "error", yandex: "waiting", ai: "waiting" };

export default function AuditWorkspace() {
  const [result, setResult] = useState<AuditResponse | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [stage, setStage] = useState<AuditStage>(initialStage);

  async function exportAudit() {
    if (!result) return;
    setIsExporting(true);
    try {
      const response = await fetch("/api/audit/export", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ result }) });
      if (!response.ok) throw new Error("Export failed");
      const blob = await response.blob();
      const disposition = response.headers.get("content-disposition") ?? "";
      const filename = decodeURIComponent(disposition.match(/filename\*=UTF-8''([^;]+)/)?.[1] ?? "seo-audit.xlsx");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = filename;
      link.click();
      URL.revokeObjectURL(link.href);
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <div className="space-y-6">
      <section aria-labelledby="audit-form-heading" className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <h2 id="audit-form-heading" className="text-xl font-semibold">Новый аудит</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">Укажите сайт и ограничение на количество страниц для сканирования.</p>
        <AuditForm isSubmitting={isSubmitting} onSubmittingChange={setIsSubmitting} onStart={() => { setResult(null); setStage({ screamingFrog: "crawling", yandex: "waiting", ai: "waiting" }); }} onStage={setStage} onSuccess={(auditResult) => { setResult(auditResult); setStage({ screamingFrog: "completed", yandex: auditResult.yandex.status, ai: auditResult.ai.status }); }} onError={() => setStage((current) => ({ ...current, screamingFrog: current.screamingFrog === "crawling" ? "error" : current.screamingFrog, ai: current.ai === "analyzing" ? "error" : current.ai }))} />
      </section>
      <DataSources stage={stage} hasStarted={isSubmitting || result !== null} />
      <AuditResult result={result} onExport={exportAudit} isExporting={isExporting} />
    </div>
  );
}
