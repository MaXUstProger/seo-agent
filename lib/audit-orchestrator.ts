import { createAuditCrossAnalysis } from "@/lib/audit-cross-analysis";
import { createUnifiedAuditData } from "@/lib/audit-data";
import { runCrawlAudit } from "@/lib/audit-crawl";
import { runAiAuditAnalysisFromData } from "@/lib/ai/audit-analysis";
import { AiProviderError } from "@/lib/ai/provider";
import type { AiBudgetSummary } from "@/lib/ai/budget";
import type { AuditRunResult, AuditStage } from "@/lib/audit-types";
import { getNormalizedYandexWebmasterData } from "@/lib/yandex-webmaster-normalizer";
import { YandexWebmasterError, type YandexWebmasterFailureReason } from "@/lib/yandex-webmaster";

type StageReporter = (stage: AuditStage) => void;

type FullAuditOutcome =
  | { ok: true; result: AuditRunResult }
  | { ok: false; status: number; message: string };

export async function runFullAudit(
  url: string,
  limit: 50,
  reportStage: StageReporter,
): Promise<FullAuditOutcome> {
  reportStage({ screamingFrog: "crawling", yandex: "waiting", ai: "waiting" });
  const crawlExecution = await runCrawlAudit(url, limit);

  if (!crawlExecution.ok) {
    reportStage({ screamingFrog: "error", yandex: "waiting", ai: "waiting" });
    return { ok: false, status: crawlExecution.status, message: crawlExecution.response.message };
  }

  reportStage({ screamingFrog: "completed", yandex: "loading", ai: "waiting" });
  let yandex = null;
  let yandexMessage: string | undefined;
  let yandexReason: YandexWebmasterFailureReason | undefined;

  try {
    yandex = await getNormalizedYandexWebmasterData(getHostname(url));
  } catch (error) {
    const failure = getYandexFailure(error, getHostname(url));
    yandexMessage = failure.message;
    yandexReason = failure.reason;
  }

  const unifiedData = createUnifiedAuditData(
    crawlExecution.crawlData,
    yandex,
    yandex ? undefined : { available: false, message: yandexMessage ?? "Яндекс Вебмастер временно недоступен." },
  );
  const crossAnalysis = createAuditCrossAnalysis(unifiedData);
  const yandexStage = yandex ? "completed" : "unavailable";
  reportStage({ screamingFrog: "completed", yandex: yandexStage, ai: "analyzing" });

  let ai: AuditRunResult["ai"];
  try {
    const aiResult = await runAiAuditAnalysisFromData(unifiedData);
    ai = {
      status: "completed",
      analysis: aiResult.analysis,
      provider: aiResult.provider,
      model: aiResult.model,
    };
    reportStage({ screamingFrog: "completed", yandex: yandexStage, ai: "completed" });
  } catch (error) {
    if (error instanceof AiProviderError && error.code === "budget_error") {
      ai = {
        status: "budget-limit",
        errorCode: "budget_error",
        errorMessage: "AI-анализ не выполнен: достигнут лимит расходов.",
        ...(isAiBudgetSummary(error.details) ? { budget: error.details } : {}),
      };
      reportStage({ screamingFrog: "completed", yandex: yandexStage, ai: "budget-limit" });
    } else {
      ai = {
        status: "error",
        errorCode: error instanceof AiProviderError ? error.code : "unknown_error",
        errorMessage: error instanceof AiProviderError
          ? error.message
          : "Не удалось завершить AI-анализ.",
        ...(error instanceof AiProviderError && typeof error.details?.detail === "string"
          ? { errorDetail: error.details.detail }
          : {}),
      };
      reportStage({ screamingFrog: "completed", yandex: yandexStage, ai: "error" });
    }
  }

  return {
    ok: true,
    result: {
      success: true,
      message: "Audit completed",
      url,
      limit,
      completedAt: new Date().toISOString(),
      crawl: crawlExecution.response,
      unifiedData,
      crossAnalysis,
      yandex: yandex
        ? { status: "completed" }
        : {
            status: "unavailable",
            ...(yandexReason ? { reason: yandexReason } : {}),
            ...(yandexMessage ? { message: yandexMessage } : {}),
          },
      ai,
    },
  };
}

function getYandexFailure(error: unknown, hostname: string): {
  reason: YandexWebmasterFailureReason;
  message: string;
} {
  if (error instanceof YandexWebmasterError) {
    const messages: Record<YandexWebmasterFailureReason, string> = {
      site_not_found: `Сайт ${hostname} не найден среди доступных сайтов Яндекс Вебмастера.`,
      auth_error: "Не удалось авторизоваться в Яндекс Вебмастере. Проверьте подключение.",
      network_error: "Не удалось связаться с Яндекс Вебмастером. Повторите аудит позже.",
      api_error: "Яндекс Вебмастер временно вернул ошибку API. Повторите аудит позже.",
      configuration_error: "Подключение Яндекс Вебмастера не настроено.",
    };
    return { reason: error.reason, message: messages[error.reason] };
  }

  return {
    reason: "api_error",
    message: "Яндекс Вебмастер временно вернул ошибку API. Повторите аудит позже.",
  };
}

function getHostname(url: string) {
  return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
}

function isAiBudgetSummary(value: unknown): value is AiBudgetSummary {
  return (
    typeof value === "object" &&
    value !== null &&
    "limitRub" in value &&
    "spentRub" in value &&
    "remainingRub" in value &&
    typeof value.limitRub === "number" &&
    typeof value.spentRub === "number" &&
    typeof value.remainingRub === "number"
  );
}
