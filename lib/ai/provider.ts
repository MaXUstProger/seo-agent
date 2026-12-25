export type AiPriority = "high" | "medium" | "low";
export type AiConfidence = "high" | "medium" | "low";
export type AiSource = "screaming-frog" | "yandex-webmaster" | "cross-analysis" | "combined";
export type AiErrorCode =
  | "budget_error"
  | "configuration_error"
  | "auth_error"
  | "network_error"
  | "provider_api_error"
  | "invalid_provider_response"
  | "structured_output_validation_error"
  | "post_processing_error"
  | "unknown_error";

export type AiAnalysisItem = {
  priority: AiPriority;
  evidence: string[];
  source: AiSource;
  confidence: AiConfidence;
  statement: string;
};

export type AiAnalysisResult = {
  findings: AiAnalysisItem[];
  interpretation: AiAnalysisItem[];
  actions: AiAnalysisItem[];
};

export type AiProviderResult = {
  analysis: AiAnalysisResult;
  rawStructuredOutput: unknown;
};

export type AiProviderErrorDetails = Record<string, string | number | boolean | string[] | null>;

export type AiResponseMetadata = {
  responseStatus: string | null;
  incompleteReason: string | null;
  hasOutputText: boolean;
  outputTextLength: number | null;
  outputItemTypes: string[];
  contentItemTypes: string[];
  hasUsage: boolean;
  inputTokens: number | null;
  outputTokens: number | null;
};

export type AiAnalysisInput = {
  site: { url: string | null };
  sourceStatus: {
    screamingFrog: { available: boolean };
    yandex: { available: boolean };
  };
  dataLimitations: string[];
  crawl: Record<string, unknown> | null;
  yandex: Record<string, unknown> | null;
  crossAnalysis: Record<string, unknown> | null;
};

export interface AiProvider {
  readonly name: string;
  readonly model: string;
  analyze(input: AiAnalysisInput): Promise<AiProviderResult>;
}

export class AiProviderError extends Error {
  constructor(
    message: string,
    public readonly status = 502,
    public debug?: unknown,
    public readonly code: AiErrorCode = "unknown_error",
    public readonly details?: AiProviderErrorDetails,
  ) {
    super(message);
    this.name = "AiProviderError";
  }
}

export function createProviderHttpError(status: number) {
  return new AiProviderError(
    status === 401 || status === 403
      ? "Yandex AI Studio отклонил авторизацию. Проверьте подключение."
      : `Yandex AI Studio вернул HTTP ${status}.`,
    status,
    undefined,
    status === 401 || status === 403 ? "auth_error" : "provider_api_error",
    { detail: "http_error", httpStatus: status },
  );
}

export function getAiResponseMetadata(value: unknown): AiResponseMetadata {
  if (!isRecord(value)) {
    return {
      responseStatus: null,
      incompleteReason: null,
      hasOutputText: false,
      outputTextLength: null,
      outputItemTypes: [],
      contentItemTypes: [],
      hasUsage: false,
      inputTokens: null,
      outputTokens: null,
    };
  }

  const output = Array.isArray(value.output) ? value.output : [];
  const outputItemTypes = output.flatMap((item) => isRecord(item) && typeof item.type === "string" ? [item.type] : []);
  const contentItemTypes = output.flatMap((item) => {
    if (!isRecord(item) || !Array.isArray(item.content)) {
      return [];
    }

    return item.content.flatMap((content) => isRecord(content) && typeof content.type === "string" ? [content.type] : []);
  });
  const usage = isRecord(value.usage) ? value.usage : null;

  return {
    responseStatus: typeof value.status === "string" ? value.status : null,
    incompleteReason: isRecord(value.incomplete_details) && typeof value.incomplete_details.reason === "string"
      ? value.incomplete_details.reason
      : null,
    hasOutputText: typeof value.output_text === "string",
    outputTextLength: typeof value.output_text === "string" ? value.output_text.length : null,
    outputItemTypes,
    contentItemTypes,
    hasUsage: usage !== null,
    inputTokens: usage && typeof usage.input_tokens === "number" ? usage.input_tokens : null,
    outputTokens: usage && typeof usage.output_tokens === "number" ? usage.output_tokens : null,
  };
}

export function getStructuredOutputText(value: unknown): { text: string | null; detail: string } {
  if (!isRecord(value)) {
    return { text: null, detail: "unexpected_response_shape" };
  }

  if (typeof value.output_text === "string" && value.output_text.length > 0) {
    return { text: value.output_text, detail: "" };
  }

  if (!Array.isArray(value.output)) {
    return { text: null, detail: typeof value.output_text === "string" ? "empty_output_text" : "missing_output" };
  }

  if (value.output.length === 0) {
    return { text: null, detail: "empty_output" };
  }

  let hasContent = false;
  let hasText = false;
  let hasEmptyText = false;

  for (const outputItem of value.output) {
    if (!isRecord(outputItem) || !Array.isArray(outputItem.content)) {
      continue;
    }

    hasContent = true;
    for (const contentItem of outputItem.content) {
      if (!isRecord(contentItem) || typeof contentItem.text !== "string") {
        continue;
      }

      hasText = true;
      if (contentItem.text.length > 0) {
        return { text: contentItem.text, detail: "" };
      }
      hasEmptyText = true;
    }
  }

  if (!hasContent) {
    return { text: null, detail: "missing_content" };
  }
  if (!hasText) {
    return { text: null, detail: "missing_output_text" };
  }
  return { text: null, detail: hasEmptyText ? "empty_output_text" : "missing_output_text" };
}

export function getResponseCompletionDetail(metadata: AiResponseMetadata): string | null {
  if (metadata.responseStatus === "completed") {
    return null;
  }

  if (metadata.responseStatus === "incomplete") {
    if (metadata.incompleteReason === "max_output_tokens") {
      return "max_output_tokens_reached";
    }
    if (metadata.incompleteReason === "content_filter") {
      return "content_filtered";
    }
    return "incomplete_response";
  }

  if (metadata.responseStatus === "failed") {
    return "provider_response_failed";
  }

  return metadata.responseStatus === null ? "missing_response_status" : "response_not_completed";
}

export function validateAiAnalysisResult(value: unknown): AiAnalysisResult {
  if (
    !isRecord(value) ||
    !Array.isArray(value.findings) ||
    !Array.isArray(value.interpretation) ||
    !Array.isArray(value.actions) ||
    !value.findings.every(isAnalysisItem) ||
    !value.interpretation.every(isAnalysisItem) ||
    !value.actions.every(isAnalysisItem)
  ) {
    throw new AiProviderError(
      "Ответ Alice получен, но не прошёл проверку структуры.",
      502,
      undefined,
      "structured_output_validation_error",
    );
  }

  return {
    findings: value.findings,
    interpretation: value.interpretation,
    actions: value.actions,
  };
}

function isAnalysisItem(value: unknown): value is AiAnalysisItem {
  return (
    isRecord(value) &&
    (value.priority === "high" || value.priority === "medium" || value.priority === "low") &&
    Array.isArray(value.evidence) &&
    value.evidence.every((item) => typeof item === "string") &&
    (value.source === "screaming-frog" ||
      value.source === "yandex-webmaster" ||
      value.source === "cross-analysis" ||
      value.source === "combined") &&
    (value.confidence === "high" || value.confidence === "medium" || value.confidence === "low") &&
    typeof value.statement === "string"
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
