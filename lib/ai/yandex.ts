import {
  AiProviderError,
  createProviderHttpError,
  getAiResponseMetadata,
  getResponseCompletionDetail,
  getStructuredOutputText,
  type AiAnalysisInput,
  type AiAnalysisItem,
  type AiAnalysisResult,
  type AiProvider,
  type AiProviderResult,
  validateAiAnalysisResult,
} from "@/lib/ai/provider";
import {
  AiBudgetLimitError,
  estimateMaximumInputTokens,
  recordAiUsage,
  releaseAiBudgetReservation,
  reserveAiBudget,
  type BudgetReservation,
} from "@/lib/ai/budget";
import { YANDEX_AI_MAX_OUTPUT_TOKENS } from "@/lib/ai/config";
import { collectAbsoluteUrls, restoreKnownUrls } from "@/lib/ai/url-preservation";

const endpoint = "https://ai.api.cloud.yandex.net/v1/responses";

const analysisItemSchema = {
  type: "object",
  additionalProperties: false,
  required: ["priority", "evidence", "source", "confidence", "statement"],
  properties: {
    priority: { type: "string", enum: ["high", "medium", "low"] },
    evidence: { type: "array", items: { type: "string" } },
    source: {
      type: "string",
      enum: ["screaming-frog", "yandex-webmaster", "cross-analysis", "combined"],
    },
    confidence: { type: "string", enum: ["high", "medium", "low"] },
    statement: { type: "string" },
  },
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasKnownSignals(input: AiAnalysisInput) {
  const issueCounts = input.crawl?.issueCounts;
  const hasCrawlIssues =
    isRecord(issueCounts) && Object.values(issueCounts).some((count) => typeof count === "number" && count > 0);
  const activeDiagnostics = input.yandex?.activeDiagnostics;
  const hasActiveDiagnostics = Array.isArray(activeDiagnostics) && activeDiagnostics.length > 0;

  return hasCrawlIssues || hasActiveDiagnostics;
}

function createOutputSchema(requireEvidenceBasedAnalysis: boolean) {
  return {
    type: "object",
    additionalProperties: false,
    required: ["findings", "interpretation", "actions"],
    properties: {
      findings: {
        type: "array",
        minItems: requireEvidenceBasedAnalysis ? 1 : 0,
        items: analysisItemSchema,
      },
      interpretation: {
        type: "array",
        minItems: requireEvidenceBasedAnalysis ? 1 : 0,
        items: analysisItemSchema,
      },
      actions: { type: "array", items: analysisItemSchema },
    },
  } as const;
}

function getTokenUsage(value: unknown, details: ReturnType<typeof getAiResponseMetadata>) {
  if (!isRecord(value) || !isRecord(value.usage)) {
    throw new AiProviderError(
      "Yandex AI Studio вернул ответ без данных об использовании токенов.",
      502,
      undefined,
      "invalid_provider_response",
      { ...details, detail: "missing_usage" },
    );
  }

  const inputTokens = value.usage.input_tokens;
  const outputTokens = value.usage.output_tokens;

  if (
    typeof inputTokens !== "number" ||
    typeof outputTokens !== "number" ||
    !Number.isInteger(inputTokens) ||
    !Number.isInteger(outputTokens) ||
    inputTokens < 0 ||
    outputTokens < 0
  ) {
    throw new AiProviderError(
      "Yandex AI Studio вернул некорректные данные об использовании токенов.",
      502,
      undefined,
      "invalid_provider_response",
      { ...details, detail: "invalid_usage" },
    );
  }

  return { inputTokens, outputTokens };
}

export class YandexAiStudioProvider implements AiProvider {
  readonly name = "yandex-ai-studio";
  readonly model: string;
  private readonly fetchImplementation: typeof fetch;

  constructor(fetchImplementation: typeof fetch = fetch) {
    const folderId = process.env.YANDEX_AI_FOLDER_ID?.trim();

    if (!folderId) {
      throw new AiProviderError(
        "Подключение Yandex AI Studio не настроено.",
        503,
        undefined,
        "configuration_error",
      );
    }

    this.model = `gpt://${folderId}/aliceai-llm`;
    this.fetchImplementation = fetchImplementation;
  }

  async analyze(input: AiAnalysisInput): Promise<AiProviderResult> {
    const apiKey = process.env.YANDEX_AI_API_KEY?.trim();

    if (!apiKey) {
      throw new AiProviderError(
        "Подключение Yandex AI Studio не настроено.",
        503,
        undefined,
        "configuration_error",
      );
    }

    const requireEvidenceBasedAnalysis = hasKnownSignals(input);
    const instructions = [
      "You are an SEO analysis assistant. Use only facts explicitly present in the supplied structured input.",
      "Priority means practical action urgency and potential SEO importance, never confidence or mere fact existence. A finding may be an issue, observation, limitation, historical fact, or search-engine diagnostic; do not turn every finding into an issue.",
      "Use high priority only for a confirmed, materially important problem with evidence of meaningful scale or importance that needs attention first. Use medium for localized confirmed problems, potentially meaningful situations needing diagnosis, or search-engine recommendations worth checking. Use low for informational facts, crawl limitations, observations without demonstrated negative effect, cosmetic recommendations, low-evidence concerns, and historical observations not confirmed by the current crawl.",
      "Examples that are normally low priority by themselves: the number of crawled URLs, HTTP distribution, SQI or searchable-page counts, unconfirmed historical 404s, BIG_FAVICON_ABSENT, and parameterized URLs in search. A directly confirmed low-priority fact may still have high confidence.",
      "Do not invent URLs, metrics, causes, current states, or relationships between search queries and URLs.",
      "Strictly separate response levels: findings are directly source-confirmed facts, interpretation explains possible meaning without adding facts, and actions are conditional next steps supported by findings.",
      "In findings, do not call something a problem, error, bad, harmful, or requiring a fix unless the source itself classifies it that way. State the fact instead, for example that a URL has no Title. A Yandex diagnostic may be called a problem or recommendation only according to its severity and state.",
      "Screaming Frog describes the current crawl only. Yandex historicalProblemUrls describe historical Yandex observations. Never combine them into a statement about current HTTP states or current page counts.",
      "For historical Yandex HTTP data, always state the accessDate and call it historical. currentCrawl.found false means only that the URL was not encountered in the current crawl; it does not prove the URL is currently 404, fixed, deleted, redirected, or available.",
      "Do not call historical Yandex HTTP codes current errors unless currentCrawl.found is true and its statusCode confirms the same current state.",
      "Screaming Frog status code 0 is not an HTTP status code and is not an HTTP error. Do not infer its cause. Identify the specific URL and recommend separately checking why no normal HTTP code was recorded.",
      "Indexable and non-indexable are Screaming Frog classifications for URLs in the current crawl only. Do not translate them into claims that URLs are or can be in a search engine index. State the source classification and current crawl scope exactly.",
      "Do not treat a missing Title, Description, or H1 as an automatic SEO problem. Pages such as basket, cart, checkout, login, account, search, filter, and other service pages may intentionally not target search traffic. For an apparently service page, first determine whether it should participate in search indexing, its current Screaming Frog indexability classification, and the exclusion mechanism if data provides it. If purpose or mechanism cannot be reliably determined from input, say that it requires verification and do not recommend metadata, noindex, robots, canonical, or redirects solely because they are missing.",
      "If Yandex Webmaster reports TOO_MANY_DOMAINS_ON_SEARCH, the fact is only that this active diagnostic exists. Do not infer mirrors, duplicates, redirects, canonical settings, or a specific domain configuration as the cause. Interpret it as requiring cause investigation; the first action is to determine which domains or hosts Yandex sees and why, before suggesting any redirect, canonical, or other fix.",
      "If ERRORS_IN_SITEMAPS is present only as an active Yandex Webmaster diagnostic without sitemap error details, do not infer the specific errors, prescribe a fix, or recommend resubmitting a sitemap. The first action is to obtain and review the diagnostic details, then determine the concrete errors before recommending any correction.",
      "Treat parameterized URLs in search as facts, not automatic problems. Do not automatically recommend canonical, noindex, robots rules, redirects, or URL removal. First compare the parameterized URL with its base page and determine whether content changes, the URL is independently useful, it creates a duplicate, and it should be indexed.",
      "Treat BIG_FAVICON_ABSENT only as a Yandex Webmaster recommendation. It may be described as potentially relevant to visual presentation where a favicon is used, but never as evidence about SQI, rankings, positions, ranking, or organic traffic.",
      "Do not make causal claims such as reducing rankings, SQI, positions, or ranking quality unless that causal relation is explicitly present in the input.",
      "Conclusions from Screaming Frog apply only to URLs actually included in the current crawl, using crawl.checkedPages and crawl.summary.totalUrls as the sample size. Yandex samples are also not the complete site. Do not generalize a sample finding to the whole site or claim that the site has no issue when it was not found in the current crawl.",
      "Confidence measures evidential support independently from priority: high is only for a fact directly present in input or an unambiguous cross-analysis; medium is a supported interpretation requiring verification; low is a hypothesis or an item with insufficient or historical data. Never assign high confidence to an assumed cause.",
      "Actions must be gated and staged: fact, determine whether it is actually a problem, diagnose the cause, confirm it, then choose a fix. When the cause or need for a fix is unknown, the first action must be investigation, not canonical, noindex, robots, redirect, or another technical change.",
      "When data is insufficient, use medium or low confidence and state in Russian that the item requires verification, may be a problem if a stated condition holds, or cannot be confirmed from available data.",
      "Respect all dataLimitations in the input. Return Russian text only.",
      "First enumerate confirmed facts from the input in findings, then explain only significant findings in interpretation.",
      "Every item must cite factual evidence from the input. Actions may be empty when no action is justified.",
      requireEvidenceBasedAnalysis
        ? "The input contains nonzero crawl issue counts or active PRESENT diagnostics. findings and interpretation must not be empty."
        : "If no supported finding exists, findings, interpretation, and actions may be empty.",
    ].join(" ");
    const serializedInput = JSON.stringify(input);
    let reservation: BudgetReservation;

    try {
      reservation = await reserveAiBudget(
        estimateMaximumInputTokens([instructions, serializedInput]),
        YANDEX_AI_MAX_OUTPUT_TOKENS,
      );
    } catch (error) {
      if (error instanceof AiBudgetLimitError) {
        throw new AiProviderError(
          "AI budget limit reached.",
          429,
          undefined,
          "budget_error",
          error.summary,
        );
      }

      throw new AiProviderError(
        "Не удалось подготовить проверку лимита расходов AI.",
        500,
        undefined,
        "configuration_error",
      );
    }

    let usageRecorded = false;
    let response: Response;

    try {
      try {
        response = await this.fetchImplementation(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Api-Key ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: this.model,
          temperature: 0.1,
          max_output_tokens: YANDEX_AI_MAX_OUTPUT_TOKENS,
          instructions,
          input: serializedInput,
          text: {
            format: {
              type: "json_schema",
              name: "seo_audit_analysis",
              strict: true,
              schema: createOutputSchema(requireEvidenceBasedAnalysis),
            },
            verbosity: "low",
          },
        }),
        });
      } catch {
        throw new AiProviderError(
          "Не удалось связаться с Yandex AI Studio.",
          502,
          undefined,
          "network_error",
          { detail: "request_failed" },
        );
      }
      if (!response.ok) {
        throw createProviderHttpError(response.status);
      }

      let responseBody: unknown;
      try {
        responseBody = await response.json();
      } catch {
        throw new AiProviderError(
          "Yandex AI Studio вернул ответ, который не удалось прочитать.",
          502,
          undefined,
          "invalid_provider_response",
          { detail: "invalid_json_response" },
        );
      }
      const responseMetadata = getAiResponseMetadata(responseBody);
      const tokenUsage = getTokenUsage(responseBody, responseMetadata);
      await recordAiUsage(reservation, {
        provider: this.name,
        model: this.model,
        inputTokens: tokenUsage.inputTokens,
        outputTokens: tokenUsage.outputTokens,
      });
      usageRecorded = true;

      const completionDetail = getResponseCompletionDetail(responseMetadata);
      if (completionDetail) {
        throw new AiProviderError(
          "Yandex AI Studio не завершил structured response.",
          502,
          undefined,
          "invalid_provider_response",
          { ...responseMetadata, detail: completionDetail },
        );
      }

      const output = getStructuredOutputText(responseBody);
      if (!output.text) {
        throw new AiProviderError(
          "Yandex AI Studio вернул ответ без structured output.",
          502,
          undefined,
          "invalid_provider_response",
          { ...responseMetadata, detail: output.detail },
        );
      }

      try {
        const rawStructuredOutput: unknown = JSON.parse(output.text);
        const parsedAnalysis = validateAiAnalysisResult(rawStructuredOutput);
        let analysis: AiAnalysisResult;
        try {
          analysis = restoreAnalysisUrls(parsedAnalysis, collectAbsoluteUrls(input));
        } catch {
          throw new AiProviderError(
            "Не удалось обработать URL в ответе AI.",
            502,
            undefined,
            "post_processing_error",
            { ...responseMetadata, detail: "url_restoration_failed" },
          );
        }

        if (requireEvidenceBasedAnalysis && (analysis.findings.length === 0 || analysis.interpretation.length === 0)) {
          throw new AiProviderError(
            "Ответ Alice не содержит обязательных выводов для доступных данных аудита.",
            502,
            { rawStructuredOutput },
            "structured_output_validation_error",
            { ...responseMetadata, detail: "required_analysis_missing" },
          );
        }

        return { analysis, rawStructuredOutput };
      } catch (error) {
        if (error instanceof AiProviderError) {
          throw error;
        }

        throw new AiProviderError(
          "Yandex AI Studio вернул некорректный structured output.",
          502,
          undefined,
          "invalid_provider_response",
          { ...responseMetadata, detail: "invalid_json" },
        );
      }
    } catch (error) {
      if (error instanceof AiProviderError) {
        throw error;
      }

      throw new AiProviderError(
        "Не удалось завершить запрос к Yandex AI Studio.",
        502,
        undefined,
        "unknown_error",
      );
    } finally {
      if (!usageRecorded) {
        await releaseAiBudgetReservation(reservation);
      }
    }
  }
}

function restoreAnalysisUrls(analysis: AiAnalysisResult, sourceUrls: string[]): AiAnalysisResult {
  if (sourceUrls.length === 0) {
    return analysis;
  }

  const restoreItem = (item: AiAnalysisItem): AiAnalysisItem => ({
    ...item,
    statement: restoreKnownUrls(item.statement, sourceUrls),
    evidence: item.evidence.map((evidence) => restoreKnownUrls(evidence, sourceUrls)),
  });

  return {
    findings: analysis.findings.map(restoreItem),
    interpretation: analysis.interpretation.map(restoreItem),
    actions: analysis.actions.map(restoreItem),
  };
}
