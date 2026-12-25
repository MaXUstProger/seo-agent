import type { UnifiedAuditData } from "@/lib/audit-data";
import type { AuditCrossAnalysis } from "@/lib/audit-cross-analysis";
import type { CrawlAuditSuccess } from "@/lib/audit-crawl";
import type { AiAnalysisResult, AiErrorCode } from "@/lib/ai/provider";
import type { YandexWebmasterFailureReason } from "@/lib/yandex-webmaster";

export type AuditStage = {
  screamingFrog: "crawling" | "completed" | "error";
  yandex: "waiting" | "loading" | "completed" | "unavailable";
  ai: "waiting" | "analyzing" | "completed" | "budget-limit" | "error";
};

export type AiAuditOutcome =
  | { status: "completed"; analysis: AiAnalysisResult; provider: string; model: string }
  | {
      status: "budget-limit";
      errorCode: "budget_error";
      errorMessage: string;
      budget?: { limitRub: number; spentRub: number; remainingRub: number };
    }
  | { status: "error"; errorCode: AiErrorCode; errorMessage: string; errorDetail?: string };

export type AuditRunResult = {
  success: true;
  message: "Audit completed";
  url: string;
  limit: 50;
  completedAt: string;
  crawl: CrawlAuditSuccess;
  unifiedData: UnifiedAuditData;
  crossAnalysis: AuditCrossAnalysis;
  yandex: {
    status: "completed" | "unavailable";
    reason?: YandexWebmasterFailureReason;
    message?: string;
  };
  ai: AiAuditOutcome;
};
