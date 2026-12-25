"use client";

import { type FormEvent, useState } from "react";
import type { AuditRunResult, AuditStage } from "@/lib/audit-types";

export type AuditResponse = AuditRunResult;

type AuditFormProps = {
  isSubmitting: boolean;
  onSubmittingChange: (isSubmitting: boolean) => void;
  onStart: () => void;
  onStage: (stage: AuditStage) => void;
  onSuccess: (result: AuditResponse) => void;
  onError: () => void;
};

const crawlLimits = [50];

export default function AuditForm({ isSubmitting, onSubmittingChange, onStart, onStage, onSuccess, onError }: AuditFormProps) {
  const [url, setUrl] = useState("");
  const [limit, setLimit] = useState(50);
  const [error, setError] = useState("");
  const [progressMessage, setProgressMessage] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmittingChange(true);
    onStart();
    setError("");
    setProgressMessage("Screaming Frog сканирует страницы сайта. Это может занять некоторое время.");

    try {
      const response = await fetch("/api/audit/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, limit }),
      });

      if (!response.ok || !response.body) throw new Error("Audit request failed");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let receivedResult = false;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line) continue;
          const auditEvent: unknown = JSON.parse(line);
          if (isStageEvent(auditEvent)) {
            onStage(auditEvent.stage);
            setProgressMessage(getProgressMessage(auditEvent.stage));
          } else if (isResultEvent(auditEvent)) {
            receivedResult = true;
            onSuccess(auditEvent.result);
            setProgressMessage("");
          } else if (isErrorEvent(auditEvent)) {
            throw new Error(auditEvent.message);
          }
        }
      }

      if (!receivedResult) throw new Error("Audit did not return a result");
    } catch {
      setError("Не удалось завершить аудит. Проверьте URL и повторите попытку.");
      onError();
    } finally {
      onSubmittingChange(false);
    }
  }

  return (
    <form className="mt-6 grid gap-5 sm:grid-cols-[minmax(0,1fr)_180px]" onSubmit={handleSubmit}>
      <label className="grid gap-2 text-sm font-medium text-slate-800">
        URL сайта
        <input className="h-11 rounded-lg border border-slate-300 bg-white px-3 text-base outline-none transition placeholder:text-slate-400 focus:border-emerald-600 focus:ring-3 focus:ring-emerald-100" type="url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://example.com" required />
      </label>
      <label className="grid gap-2 text-sm font-medium text-slate-800">
        Лимит сканирования
        <select className="h-11 rounded-lg border border-slate-300 bg-white px-3 text-base outline-none transition focus:border-emerald-600 focus:ring-3 focus:ring-emerald-100" value={limit} onChange={(event) => setLimit(Number(event.target.value))}>
          {crawlLimits.map((value) => <option key={value} value={value}>{value} страниц</option>)}
        </select>
      </label>
      <div className="sm:col-span-2">
        <button className="inline-flex h-11 items-center justify-center rounded-lg bg-emerald-700 px-5 text-sm font-semibold text-white transition hover:bg-emerald-800 focus:outline-none focus:ring-3 focus:ring-emerald-200 disabled:cursor-not-allowed disabled:bg-emerald-400" type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Идёт аудит..." : "Запустить аудит"}
        </button>
        {isSubmitting && progressMessage ? <p className="mt-3 text-sm text-slate-600">{progressMessage}</p> : null}
        {error ? <p className="mt-3 text-sm text-red-700" role="alert">{error}</p> : null}
      </div>
    </form>
  );
}

function isStageEvent(value: unknown): value is { type: "stage"; stage: AuditStage } {
  return typeof value === "object" && value !== null && "type" in value && value.type === "stage" && "stage" in value;
}

function isResultEvent(value: unknown): value is { type: "result"; result: AuditResponse } {
  return typeof value === "object" && value !== null && "type" in value && value.type === "result" && "result" in value;
}

function isErrorEvent(value: unknown): value is { type: "error"; message: string } {
  return typeof value === "object" && value !== null && "type" in value && value.type === "error" && "message" in value && typeof value.message === "string";
}

function getProgressMessage(stage: AuditStage) {
  if (stage.screamingFrog === "crawling") return "Screaming Frog сканирует страницы сайта. Это может занять некоторое время.";
  if (stage.yandex === "loading") return "Получаем доступные данные Яндекс Вебмастера для этого сайта.";
  if (stage.ai === "analyzing") return "Alice AI анализирует подготовленные данные аудита.";
  return "";
}
