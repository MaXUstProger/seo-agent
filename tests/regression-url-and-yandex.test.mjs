import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ExcelJS from "exceljs";

import {
  doesYandexHostMatch,
  getYandexWebmasterData,
  normalizeYandexHostname,
} from "../lib/yandex-webmaster.ts";
import {
  collectAbsoluteUrls,
  restoreKnownUrls,
} from "../lib/ai/url-preservation.ts";
import {
  AiProviderError,
  createProviderHttpError,
  getAiResponseMetadata,
  getResponseCompletionDetail,
  getStructuredOutputText,
  validateAiAnalysisResult,
} from "../lib/ai/provider.ts";
import {
  YANDEX_AI_MAX_OUTPUT_TOKENS,
} from "../lib/ai/config.ts";
import {
  AiBudgetLimitError,
  calculateAiCost,
  getAiBudgetSummary,
  releaseAiBudgetReservation,
  reserveAiBudget,
} from "../lib/ai/budget.ts";
import { createAuditWorkbook } from "../lib/audit-excel.ts";

test("Yandex host variants match the API host_id format", () => {
  const host = { host_id: "https:example.org:443" };

  assert.equal(doesYandexHostMatch(host, "example.org"), true);
  assert.deepEqual(
    ["example.org", "https://example.org/", "http:example.org:80", "https:example.org:443"].map(
      normalizeYandexHostname,
    ),
    ["example.org", "example.org", "example.org", "example.org"],
  );
});

test("Yandex data requires an explicit hostname before any network request", async () => {
  await assert.rejects(getYandexWebmasterData(), (error) => error.status === 400);
});

test("URLs remain intact in serialized AI input and known malformed model URLs are restored", () => {
  const basketUrl = "https://example.org/basket/";
  const queryUrl = "https://example.com/catalog/?page=2&utm_source=test";
  const input = {
    crawl: { issueSamples: { missingTitle: [basketUrl, queryUrl] } },
  };
  const serialized = JSON.stringify(input);
  const sourceUrls = collectAbsoluteUrls(input);

  assert.match(serialized, /https:\/\/example\.org\/basket\//);
  assert.match(serialized, /https:\/\/example\.com\/catalog\/\?page=2&utm_source=test/);
  assert.equal(restoreKnownUrls("https:example.orgbasket", sourceUrls), basketUrl);
  assert.equal(
    restoreKnownUrls("https:example.comcatalogpage=2&utm_source=test", sourceUrls),
    queryUrl,
  );
  assert.equal(
    restoreKnownUrls("Проверить malformed URL-like https:unknown.examplepath", sourceUrls),
    "Проверить malformed URL-like https:unknown.examplepath",
  );
  assert.equal(
    restoreKnownUrls(`Ссылки: https:example.orgbasket и https:example.comcatalogpage=2&utm_source=test`, sourceUrls),
    `Ссылки: ${basketUrl} и ${queryUrl}`,
  );
});

test("provider HTTP errors are categorized without a provider request", () => {
  assert.equal(createProviderHttpError(400).code, "provider_api_error");
  assert.equal(createProviderHttpError(429).code, "provider_api_error");
  assert.equal(createProviderHttpError(401).code, "auth_error");
  assert.equal(createProviderHttpError(403).code, "auth_error");
  assert.equal(new AiProviderError("network", 502, undefined, "network_error").code, "network_error");
});

test("Alice output limit is shared by the Responses request and budget reservation", async () => {
  const providerSource = await readFile(new URL("../lib/ai/yandex.ts", import.meta.url), "utf8");

  assert.equal(YANDEX_AI_MAX_OUTPUT_TOKENS, 4000);
  assert.match(providerSource, /max_output_tokens: YANDEX_AI_MAX_OUTPUT_TOKENS/);
  assert.match(providerSource, /reserveAiBudget\([\s\S]*?YANDEX_AI_MAX_OUTPUT_TOKENS/);
  assert.match(
    providerSource,
    /recordAiUsage\(reservation,[\s\S]*?inputTokens: tokenUsage\.inputTokens,[\s\S]*?outputTokens: tokenUsage\.outputTokens/,
  );
  assert.equal(calculateAiCost(0, YANDEX_AI_MAX_OUTPUT_TOKENS), 4.8);
  assert.equal(calculateAiCost(1000, YANDEX_AI_MAX_OUTPUT_TOKENS), 5.3);

  const previousLimit = process.env.AI_BUDGET_LIMIT_RUB;
  process.env.AI_BUDGET_LIMIT_RUB = "0";
  try {
    await assert.rejects(
      reserveAiBudget(0, YANDEX_AI_MAX_OUTPUT_TOKENS),
      (error) => error instanceof AiBudgetLimitError,
    );
  } finally {
    if (previousLimit === undefined) {
      delete process.env.AI_BUDGET_LIMIT_RUB;
    } else {
      process.env.AI_BUDGET_LIMIT_RUB = previousLimit;
    }
  }
});

test("structured output validation accepts empty actions and rejects malformed evidence", () => {
  const item = {
    priority: "medium",
    confidence: "high",
    source: "screaming-frog",
    statement: "Подтверждённый факт.",
    evidence: ["https://example.org/basket/", "текст без URL"],
  };
  const valid = { findings: [item], interpretation: [item], actions: [] };

  assert.deepEqual(validateAiAnalysisResult(valid).actions, []);
  assert.throws(
    () => validateAiAnalysisResult({ findings: [item], interpretation: [item], actions: [{ ...item, evidence: null }] }),
    (error) => error instanceof AiProviderError && error.code === "structured_output_validation_error",
  );
});

test("Responses API parser reads a valid output item and reports only safe metadata", () => {
  const output = JSON.stringify({ findings: [], interpretation: [], actions: [] });
  const response = {
    status: "completed",
    output: [{ type: "message", content: [{ type: "output_text", text: output }] }],
    usage: { input_tokens: 123, output_tokens: 45 },
  };

  assert.deepEqual(getStructuredOutputText(response), { text: output, detail: "" });
  assert.deepEqual(getAiResponseMetadata(response), {
    responseStatus: "completed",
    incompleteReason: null,
    hasOutputText: false,
    outputTextLength: null,
    outputItemTypes: ["message"],
    contentItemTypes: ["output_text"],
    hasUsage: true,
    inputTokens: 123,
    outputTokens: 45,
  });
});

test("Responses API parser distinguishes missing, empty, and incomplete output safely", () => {
  assert.equal(getStructuredOutputText({ status: "completed" }).detail, "missing_output");
  assert.equal(getStructuredOutputText({ status: "completed", output: [] }).detail, "empty_output");
  assert.equal(getStructuredOutputText({ status: "completed", output: [{ type: "message" }] }).detail, "missing_content");
  assert.equal(
    getStructuredOutputText({ status: "completed", output: [{ content: [{ type: "output_text" }] }] }).detail,
    "missing_output_text",
  );
  assert.equal(
    getStructuredOutputText({ status: "completed", output: [{ content: [{ type: "output_text", text: "" }] }] }).detail,
    "empty_output_text",
  );
  const incomplete = getAiResponseMetadata({
    status: "incomplete",
    incomplete_details: { reason: "max_output_tokens" },
    usage: { input_tokens: 123, output_tokens: 1800 },
  });
  assert.equal(incomplete.responseStatus, "incomplete");
  assert.equal(incomplete.incompleteReason, "max_output_tokens");
  assert.equal(incomplete.inputTokens, 123);
  assert.equal(incomplete.outputTokens, 1800);
  assert.equal(getResponseCompletionDetail(incomplete), "max_output_tokens_reached");
  assert.equal(getResponseCompletionDetail({ ...incomplete, incompleteReason: "content_filter" }), "content_filtered");
  assert.equal(getResponseCompletionDetail({ ...incomplete, incompleteReason: null }), "incomplete_response");
  assert.equal(getResponseCompletionDetail({ ...incomplete, responseStatus: "failed" }), "provider_response_failed");
});

test("invalid JSON, invalid application structure, and missing usage remain distinct local failures", () => {
  assert.throws(() => JSON.parse("{invalid"), SyntaxError);

  const item = {
    priority: "medium",
    confidence: "high",
    source: "screaming-frog",
    statement: "Факт.",
    evidence: ["https://example.org/basket/"],
  };
  assert.throws(
    () => validateAiAnalysisResult({ findings: [item], interpretation: [item], actions: [{ ...item, evidence: null }] }),
    (error) => error instanceof AiProviderError && error.code === "structured_output_validation_error",
  );
  const malformedWithUsage = getAiResponseMetadata({
    status: "completed",
    output: [{ content: [{ type: "output_text", text: JSON.stringify({ findings: [], interpretation: [], actions: [{}] }) }] }],
    usage: { input_tokens: 123, output_tokens: 45 },
  });
  assert.equal(malformedWithUsage.hasUsage, true);
  assert.equal(malformedWithUsage.inputTokens, 123);
  assert.equal(malformedWithUsage.outputTokens, 45);

  const missingUsage = getAiResponseMetadata({ status: "failed", output: [] });
  assert.equal(missingUsage.hasUsage, false);
  assert.equal(missingUsage.inputTokens, null);
  assert.equal(missingUsage.outputTokens, null);
});

test("Excel export adds current crawl problem URLs and keeps crawl scope explicit", async () => {
  const problemUrl = "https://example.com/basket/?source=test";
  const historicalUrl = "https://example.com/old-page/";
  const summary = { totalUrls: 2, statusCodes: { "0": 1, "200": 1 }, indexable: 1, nonIndexable: 1 };
  const issues = {
    missingTitles: [problemUrl],
    missingDescriptions: [problemUrl],
    missingH1: [problemUrl],
    missingCanonicals: [problemUrl],
    crossDomainCanonicals: [],
    zeroUniqueInlinks: [],
    duplicateTitles: [],
    duplicateDescriptions: [],
    duplicateH1: [],
  };
  const result = {
    success: true,
    message: "Audit completed",
    url: "https://example.com/",
    limit: 50,
    completedAt: "2026-09-17T12:00:00.000Z",
    crawl: { success: true, message: "Crawl completed", url: "https://example.com/", limit: 50, crawlLimitApplied: true, outputFolder: "data/crawls/mock", files: ["internal_all.csv"], analysis: { summary, issues, internalLinking: [] } },
    unifiedData: {
      site: { url: "https://example.com/" },
      sourceStatus: { screamingFrog: { available: true }, yandex: { available: true } },
      crawl: {
        checkedPages: 2,
        summary,
        issues: {
          missingTitle: issues.missingTitles,
          missingDescription: issues.missingDescriptions,
          missingH1: issues.missingH1,
          duplicateTitles: [],
          duplicateDescriptions: [],
          duplicateH1: [],
          missingCanonical: issues.missingCanonicals,
          externalCanonical: [],
          zeroInternalInlinks: [],
        },
        internalLinking: [],
        pages: [
          {
            url: problemUrl,
            statusCode: 200,
            indexability: "Indexable",
            indexabilityStatus: "",
            title: "=Service page title",
            description: "Service page description",
            h1: "Basket",
            canonical: "https://example.com/basket/",
          },
          {
            url: "https://example.com/",
            statusCode: null,
            indexability: "Non-Indexable",
            indexabilityStatus: "Noindex",
            title: "Home",
            description: "Home description",
            h1: "Home",
            canonical: "https://example.com/",
          },
        ],
      },
      yandex: {
        summary: { sqi: 12, searchablePages: 42, excludedPages: 2 },
        problems: [],
        indexing: { problemUrls: [{ url: historicalUrl, status: "HTTP_ERROR", httpCode: 404, accessDate: "2025-01-01" }] },
      },
    },
    crossAnalysis: {
      available: true,
      sourceStatus: { screamingFrog: { available: true }, yandex: { available: true } },
      summary: { historicalIndexingProblemUrls: 1, historicalProblemsFoundInCurrentCrawl: 0, parameterizedUrlsInSearch: 0, yandexInSearchSampleSize: 0 },
      historicalIndexingProblems: [],
      inSearchComparison: [],
      parameterizedUrlsInSearch: { count: 0, items: [] },
    },
    yandex: { status: "completed" },
    ai: { status: "completed", provider: "yandex-ai-studio", model: "mock", analysis: { findings: [], interpretation: [], actions: [] } },
  };
  const beforeResult = JSON.stringify(result);
  const beforeUsage = await getAiBudgetSummary();
  const buffer = await createAuditWorkbook(result);
  const afterUsage = await getAiBudgetSummary();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  assert.equal(JSON.stringify(result), beforeResult);
  assert.deepEqual(afterUsage, beforeUsage);
  assert.ok(workbook.getWorksheet("Проблемные URL"));
  const problems = workbook.getWorksheet("Проблемные URL");
  assert.equal(problems.getCell("A2").value, problemUrl);
  assert.equal(problems.getCell("D2").value, "'=Service page title");
  assert.equal(problems.getCell("G2").value, "https://example.com/basket/");
  assert.match(String(problems.getCell("H2").value), /Missing Title/);
  assert.match(String(problems.getCell("H2").value), /Missing Meta Description/);
  assert.match(String(problems.getCell("H2").value), /Missing H1/);
  assert.match(String(problems.getCell("H2").value), /Missing Canonical/);
  assert.equal(problems.getColumn(1).values.includes(historicalUrl), false);

  const summarySheet = workbook.getWorksheet("Сводка");
  let scopeValue = "";
  summarySheet.eachRow((row) => {
    if (row.getCell(1).value === "Область технического аудита") {
      scopeValue = String(row.getCell(2).value);
    }
  });
  assert.match(scopeValue, /2 URL/);
  assert.equal(scopeValue.includes("50 URL"), false);
});

test("a released budget reservation does not change persisted usage", async () => {
  const before = await getAiBudgetSummary();
  const reservation = await reserveAiBudget(0, 0);
  await releaseAiBudgetReservation(reservation);
  const after = await getAiBudgetSummary();

  assert.deepEqual(after, before);
});
