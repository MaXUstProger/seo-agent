import { buildAiAuditInput, buildAiAuditInputFromData } from "@/lib/ai/audit-input";
import { getUnifiedAuditData, type UnifiedAuditData } from "@/lib/audit-data";
import { AiProviderError, type AiAnalysisResult } from "@/lib/ai/provider";
import { YandexAiStudioProvider } from "@/lib/ai/yandex";

function createInputSummary(input: Awaited<ReturnType<typeof buildAiAuditInput>>) {
  const crawlIssueCounts = input.crawl?.issueCounts;
  const activeDiagnostics = input.yandex?.activeDiagnostics;
  const crossSummary = input.crossAnalysis?.summary;

  return {
    checkedPages: input.crawl?.checkedPages ?? null,
    crawlIssueCounts: crawlIssueCounts ?? null,
    activeDiagnosticsCount: Array.isArray(activeDiagnostics) ? activeDiagnostics.length : 0,
    crossAnalysisSummary: crossSummary ?? null,
  };
}

export async function runAiAuditAnalysis(): Promise<{
  provider: string;
  model: string;
  analysis: AiAnalysisResult;
  debug?: {
    input: Awaited<ReturnType<typeof buildAiAuditInput>>;
    inputSummary: ReturnType<typeof createInputSummary>;
    rawStructuredOutput: unknown;
  };
}> {
  return runAiAuditAnalysisFromData(await getUnifiedAuditData());
}

export async function runAiAuditAnalysisFromData(data: UnifiedAuditData): Promise<{
  provider: string;
  model: string;
  analysis: AiAnalysisResult;
  debug?: {
    input: Awaited<ReturnType<typeof buildAiAuditInput>>;
    inputSummary: ReturnType<typeof createInputSummary>;
    rawStructuredOutput: unknown;
  };
}> {
  const provider = new YandexAiStudioProvider();
  const input = buildAiAuditInputFromData(data);
  let result;

  try {
    result = await provider.analyze(input);
  } catch (error) {
    if (process.env.AI_DEBUG === "true") {
      const debug = {
        input,
        inputSummary: createInputSummary(input),
        ...((error instanceof AiProviderError && typeof error.debug === "object" && error.debug !== null)
          ? error.debug
          : {}),
      };

      if (error instanceof AiProviderError) {
        error.debug = debug;
      } else {
        throw new AiProviderError("AI analysis request failed.", 500, debug);
      }
    }

    throw error;
  }

  return {
    provider: provider.name,
    model: provider.model,
    analysis: result.analysis,
    ...(process.env.AI_DEBUG === "true"
      ? {
          debug: {
            input,
            inputSummary: createInputSummary(input),
            rawStructuredOutput: result.rawStructuredOutput,
          },
        }
      : {}),
  };
}
