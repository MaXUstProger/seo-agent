import ExcelJS from "exceljs";

import type { AuditRunResult } from "./audit-types";
import type { AiAnalysisItem } from "./ai/provider";

const worksheetHeaderStyle: Partial<ExcelJS.Style> = {
  font: { bold: true, color: { argb: "FFFFFFFF" } },
  fill: { type: "pattern", pattern: "solid", fgColor: { argb: "FF047857" } },
  alignment: { vertical: "middle", wrapText: true },
};

export function isAuditRunResult(value: unknown): value is AuditRunResult {
  if (!isRecord(value) || value.success !== true || typeof value.url !== "string" || !isRecord(value.crawl)) {
    return false;
  }

  const analysis = value.crawl.analysis;
  const ai = value.ai;
  if (!isRecord(analysis) || !isRecord(analysis.summary) || !isRecord(analysis.issues) || !Array.isArray(analysis.internalLinking)) {
    return false;
  }
  const issues = analysis.issues;

  const issueKeys = [
    "missingTitles",
    "missingDescriptions",
    "missingH1",
    "missingCanonicals",
    "crossDomainCanonicals",
    "zeroUniqueInlinks",
    "duplicateTitles",
    "duplicateDescriptions",
    "duplicateH1",
  ];
  const hasIssueArrays = issueKeys.every((key) => Array.isArray(issues[key]));
  const hasSummary =
    typeof analysis.summary.totalUrls === "number" &&
    typeof analysis.summary.indexable === "number" &&
    typeof analysis.summary.nonIndexable === "number" &&
    isRecord(analysis.summary.statusCodes);

  return hasSummary && hasIssueArrays && isRecord(value.unifiedData) && isRecord(ai) && isAiOutcome(ai);
}

export async function createAuditWorkbook(result: AuditRunResult) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "SEO Agent";
  workbook.created = new Date(result.completedAt);

  addSummarySheet(workbook, result);
  addAiSheet(workbook, "Что обнаружено", "Вывод", result.ai, "findings");
  addAiSheet(workbook, "Что это означает", "Интерпретация", result.ai, "interpretation");
  addAiSheet(workbook, "Что делать", "Рекомендация", result.ai, "actions");
  addTechnicalSheet(workbook, result);
  addProblemUrlsSheet(workbook, result);

  return workbook.xlsx.writeBuffer();
}

export function createAuditFilename(url: string, completedAt: string) {
  let hostname = "site";

  try {
    hostname = new URL(url).hostname.toLowerCase().replace(/^www\./, "") || hostname;
  } catch {
    // The completed audit URL has already been validated; retain a safe fallback for export input.
  }

  const safeHostname = hostname.replace(/[^a-z0-9.-]/gi, "-").replace(/^-+|-+$/g, "") || "site";
  const date = Number.isNaN(Date.parse(completedAt))
    ? new Date().toISOString().slice(0, 10)
    : new Date(completedAt).toISOString().slice(0, 10);

  return `seo-audit-${safeHostname}-${date}.xlsx`;
}

function addSummarySheet(workbook: ExcelJS.Workbook, result: AuditRunResult) {
  const sheet = workbook.addWorksheet("Сводка");
  const analysis = result.crawl.analysis;
  const yandexSummary = result.unifiedData.yandex?.summary;
  const rows: Array<[string, string | number]> = [
    ["URL сайта", result.url],
    ["Hostname", getHostname(result.url)],
    ["Дата и время аудита", result.completedAt],
    ["Проверено страниц", analysis.summary.totalUrls],
    [
      "Область технического аудита",
      `Технический crawl Screaming Frog ограничен текущей выборкой: ${analysis.summary.totalUrls} URL. Результаты crawl нельзя автоматически распространять на весь сайт.`,
    ],
    ["Indexable по классификации Screaming Frog", analysis.summary.indexable],
    ["Non-indexable по классификации Screaming Frog", analysis.summary.nonIndexable],
    ["Коды ответа", formatStatusCodes(analysis.summary.statusCodes)],
    ["Страницы без Title", analysis.issues.missingTitles.length],
    ["Страницы без Meta Description", analysis.issues.missingDescriptions.length],
    ["Страницы без H1", analysis.issues.missingH1.length],
    ["Одинаковые Title", analysis.issues.duplicateTitles.length],
    ["Одинаковые Meta Description", analysis.issues.duplicateDescriptions.length],
    ["Одинаковые H1", analysis.issues.duplicateH1.length],
    ["Страницы без Canonical", analysis.issues.missingCanonicals.length],
    ["Canonical на другой домен", analysis.issues.crossDomainCanonicals.length],
    ["Страницы без внутренних ссылок на них", analysis.issues.zeroUniqueInlinks.length],
    ["Screaming Frog", "Завершено"],
    [
      "Яндекс Вебмастер",
      result.yandex.status === "completed"
        ? "Завершено"
        : `Недоступен: ${result.yandex.message ?? "данные временно недоступны"}`,
    ],
    ["AI-анализ", getAiStatusLabel(result)],
  ];

  if (yandexSummary?.sqi !== null && yandexSummary?.sqi !== undefined) rows.push(["ИКС", yandexSummary.sqi]);
  if (yandexSummary?.searchablePages !== null && yandexSummary?.searchablePages !== undefined) rows.push(["Страниц в поиске Яндекса", yandexSummary.searchablePages]);
  if (yandexSummary?.excludedPages !== null && yandexSummary?.excludedPages !== undefined) rows.push(["Исключено страниц Яндексом", yandexSummary.excludedPages]);
  if (result.unifiedData.yandex) rows.push(["PRESENT diagnostics", result.unifiedData.yandex.problems.length]);

  sheet.addRow(["Показатель", "Значение"]);
  rows.forEach(([label, value]) => sheet.addRow([safeText(label), safeCell(value)]));
  formatTable(sheet, 2, [34, 82]);
}

function addAiSheet(
  workbook: ExcelJS.Workbook,
  name: string,
  statementLabel: string,
  outcome: AuditRunResult["ai"],
  field: "findings" | "interpretation" | "actions",
) {
  const sheet = workbook.addWorksheet(name);
  sheet.addRow(["Приоритет", "Уверенность", "Источник", statementLabel, "Доказательства"]);

  if (outcome.status !== "completed") {
    const errorDetail = outcome.status === "error" ? outcome.errorDetail : undefined;
    sheet.addRow(["", "", "", safeText(`${outcome.errorMessage} (${outcome.errorCode}${errorDetail ? `: ${errorDetail}` : ""})`), ""]);
  } else if (outcome.analysis[field].length === 0) {
    sheet.addRow(["", "", "", "Нет обоснованных рекомендаций в текущем AI-анализе.", ""]);
  } else {
    outcome.analysis[field].forEach((item) => addAiRow(sheet, item));
  }

  formatTable(sheet, Math.max(2, sheet.rowCount), [14, 14, 24, 62, 72]);
}

function addAiRow(sheet: ExcelJS.Worksheet, item: AiAnalysisItem) {
  sheet.addRow([
    safeText(item.priority),
    safeText(item.confidence),
    safeText(getSourceLabel(item.source)),
    safeText(item.statement),
    safeText(item.evidence.join("\n")),
  ]);
}

function addTechnicalSheet(workbook: ExcelJS.Workbook, result: AuditRunResult) {
  const sheet = workbook.addWorksheet("Технические данные");
  const analysis = result.crawl.analysis;
  const rows: Array<[string, string, string | number]> = [
    ["Screaming Frog", "Проверено страниц", analysis.summary.totalUrls],
    ["Screaming Frog", "Коды ответа", formatStatusCodes(analysis.summary.statusCodes)],
    ["Screaming Frog", "Indexable по классификации", analysis.summary.indexable],
    ["Screaming Frog", "Non-indexable по классификации", analysis.summary.nonIndexable],
    ["Screaming Frog", "Страницы без Title", analysis.issues.missingTitles.length],
    ["Screaming Frog", "Страницы без Description", analysis.issues.missingDescriptions.length],
    ["Screaming Frog", "Страницы без H1", analysis.issues.missingH1.length],
    ["Screaming Frog", "Страницы без Canonical", analysis.issues.missingCanonicals.length],
    ["Screaming Frog", "Canonical на другой домен", analysis.issues.crossDomainCanonicals.length],
    ["Screaming Frog", "0 Unique Inlinks", analysis.issues.zeroUniqueInlinks.length],
  ];

  result.unifiedData.yandex?.problems.forEach((problem) => {
    rows.push(["Яндекс Вебмастер", "PRESENT diagnostic", `${problem.code}${problem.severity ? ` (${problem.severity})` : ""}`]);
  });
  result.unifiedData.yandex?.indexing?.problemUrls.forEach((problem) => {
    rows.push([
      "Яндекс Вебмастер",
      "Историческое наблюдение индексирования",
      `${problem.url} | ${problem.status}${problem.httpCode !== null ? ` | ${problem.httpCode}` : ""}${problem.accessDate ? ` | ${problem.accessDate}` : ""}`,
    ]);
  });
  if (result.crossAnalysis.available) {
    rows.push(["Сопоставление данных", "Исторических проблем индексирования", result.crossAnalysis.summary.historicalIndexingProblemUrls]);
    rows.push(["Сопоставление данных", "Параметризованных URL в поиске", result.crossAnalysis.summary.parameterizedUrlsInSearch]);
  }

  sheet.addRow(["Источник", "Показатель", "Значение"]);
  rows.forEach(([source, metric, value]) => sheet.addRow([safeText(source), safeText(metric), safeCell(value)]));
  formatTable(sheet, 3, [24, 40, 100]);
}

function addProblemUrlsSheet(workbook: ExcelJS.Workbook, result: AuditRunResult) {
  const sheet = workbook.addWorksheet("Проблемные URL");
  sheet.addRow([
    "URL",
    "HTTP / Crawl status",
    "Indexability",
    "Title",
    "Meta Description",
    "H1",
    "Canonical",
    "Проблемы",
  ]);

  const pages = result.unifiedData.crawl?.pages ?? [];
  const issuesByUrl = collectCrawlIssues(result.crawl.analysis);

  pages
    .filter((page) => issuesByUrl.has(page.url))
    .sort((left, right) => left.url.localeCompare(right.url))
    .forEach((page) => {
      sheet.addRow([
        safeText(page.url),
        safeText(formatCrawlStatus(page.statusCode)),
        safeText(formatIndexability(page.indexability, page.indexabilityStatus)),
        safeText(page.title),
        safeText(page.description),
        safeText(page.h1),
        safeText(page.canonical),
        safeText([...issuesByUrl.get(page.url)!].join("\n")),
      ]);
    });

  formatTable(sheet, Math.max(2, sheet.rowCount), [54, 22, 28, 38, 48, 34, 54, 42]);
}

function collectCrawlIssues(analysis: AuditRunResult["crawl"]["analysis"]) {
  const issuesByUrl = new Map<string, Set<string>>();
  const addUrls = (urls: string[], label: string) => {
    urls.forEach((url) => addIssue(url, label));
  };
  const addIssue = (url: string, label: string) => {
    const labels = issuesByUrl.get(url) ?? new Set<string>();
    labels.add(label);
    issuesByUrl.set(url, labels);
  };

  addUrls(analysis.issues.missingTitles, "Missing Title");
  addUrls(analysis.issues.missingDescriptions, "Missing Meta Description");
  addUrls(analysis.issues.missingH1, "Missing H1");
  addUrls(analysis.issues.missingCanonicals, "Missing Canonical");
  analysis.issues.crossDomainCanonicals.forEach((issue) => addIssue(issue.url, "Canonical on another domain"));
  analysis.issues.zeroUniqueInlinks.forEach((issue) => addIssue(issue.url, "0 internal incoming links"));
  analysis.issues.duplicateTitles.forEach((issue) => addUrls(issue.urls, "Duplicate Title"));
  analysis.issues.duplicateDescriptions.forEach((issue) => addUrls(issue.urls, "Duplicate Meta Description"));
  analysis.issues.duplicateH1.forEach((issue) => addUrls(issue.urls, "Duplicate H1"));

  return issuesByUrl;
}

function formatCrawlStatus(statusCode: number | null) {
  return statusCode === null || statusCode === 0
    ? "Screaming Frog: нет стандартного HTTP status"
    : String(statusCode);
}

function formatIndexability(indexability: string, indexabilityStatus: string) {
  return indexabilityStatus ? `${indexability} (${indexabilityStatus})` : indexability;
}

function formatTable(sheet: ExcelJS.Worksheet, lastRow: number, widths: number[]) {
  const header = sheet.getRow(1);
  header.eachCell((cell) => {
    cell.style = worksheetHeaderStyle;
  });
  header.height = 24;
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.autoFilter = { from: "A1", to: { row: lastRow, column: widths.length } };
  widths.forEach((width, index) => {
    sheet.getColumn(index + 1).width = width;
  });
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber > 1) {
      row.alignment = { vertical: "top", wrapText: true };
    }
  });
}

function getAiStatusLabel(result: AuditRunResult) {
  if (result.ai.status === "completed") return "Завершено";
  if (result.ai.status === "budget-limit") return "Лимит расходов достигнут";
  return "Ошибка";
}

function getSourceLabel(source: AiAnalysisItem["source"]) {
  const labels: Record<AiAnalysisItem["source"], string> = {
    "screaming-frog": "Screaming Frog",
    "yandex-webmaster": "Яндекс Вебмастер",
    "cross-analysis": "Сопоставление данных",
    combined: "Сопоставление источников",
  };

  return labels[source] ?? source;
}

function formatStatusCodes(statusCodes: Record<string, number>) {
  return Object.entries(statusCodes).map(([code, count]) => `${code}: ${count}`).join(", ") || "Нет данных";
}

function getHostname(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

function safeCell(value: string | number) {
  return typeof value === "string" ? safeText(value) : value;
}

function safeText(value: unknown) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const normalized = text ?? "";
  return /^[=+\-@]/.test(normalized.trimStart()) ? `'${normalized}` : normalized;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAiOutcome(value: Record<string, unknown>) {
  if (value.status === "error" || value.status === "budget-limit") {
    return typeof value.errorCode === "string" && typeof value.errorMessage === "string";
  }

  if (value.status !== "completed" || !isRecord(value.analysis)) {
    return false;
  }
  const analysis = value.analysis;

  return ["findings", "interpretation", "actions"].every((key) => Array.isArray(analysis[key]));
}
