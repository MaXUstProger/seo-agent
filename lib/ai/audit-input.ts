import { getUnifiedAuditData } from "@/lib/audit-data";
import { createAuditCrossAnalysis } from "@/lib/audit-cross-analysis";
import type { AiAnalysisInput } from "@/lib/ai/provider";

const issueUrlLimit = 10;
const duplicateGroupLimit = 5;
const duplicateUrlLimit = 5;
const yandexItemLimit = 10;

function limitUrls(urls: string[]) {
  return urls.slice(0, issueUrlLimit);
}

function createDuplicateSamples(groups: Array<{ value: string; urls: string[] }>) {
  return groups.slice(0, duplicateGroupLimit).map((group) => ({
    value: group.value,
    urls: group.urls.slice(0, duplicateUrlLimit),
  }));
}

export async function buildAiAuditInput(): Promise<AiAnalysisInput> {
  return buildAiAuditInputFromData(await getUnifiedAuditData());
}

export function buildAiAuditInputFromData(auditData: Awaited<ReturnType<typeof getUnifiedAuditData>>): AiAnalysisInput {
  const crossAnalysis = createAuditCrossAnalysis(auditData);
  const crawlLimitation = auditData.crawl
    ? `Screaming Frog findings apply only to the URLs included in the current crawl (checkedPages: ${auditData.crawl.checkedPages}).`
    : "Screaming Frog findings are unavailable for the current crawl.";

  return {
    site: auditData.site,
    sourceStatus: {
      screamingFrog: { available: auditData.sourceStatus.screamingFrog.available },
      yandex: { available: auditData.sourceStatus.yandex.available },
    },
    dataLimitations: [
      crawlLimitation,
      "Yandex Webmaster data can be historical and must not be treated as current crawl data.",
      "A historical Yandex HTTP 404 is not a current error unless the current crawl confirms it.",
      "URLs with query parameters in Yandex search are facts, not automatically problems.",
      "Only diagnostics with state PRESENT are included as active diagnostics; ABSENT diagnostics are excluded.",
      "Search performance queries are not linked to individual URLs in this input.",
    ],
    crawl: auditData.crawl
      ? {
          checkedPages: auditData.crawl.checkedPages,
          summary: auditData.crawl.summary,
          issueCounts: {
            missingTitle: auditData.crawl.issues.missingTitle.length,
            missingDescription: auditData.crawl.issues.missingDescription.length,
            missingH1: auditData.crawl.issues.missingH1.length,
            duplicateTitles: auditData.crawl.issues.duplicateTitles.length,
            duplicateDescriptions: auditData.crawl.issues.duplicateDescriptions.length,
            duplicateH1: auditData.crawl.issues.duplicateH1.length,
            missingCanonical: auditData.crawl.issues.missingCanonical.length,
            externalCanonical: auditData.crawl.issues.externalCanonical.length,
            zeroInternalInlinks: auditData.crawl.issues.zeroInternalInlinks.length,
          },
          issueSamples: {
            missingTitle: limitUrls(auditData.crawl.issues.missingTitle),
            missingDescription: limitUrls(auditData.crawl.issues.missingDescription),
            missingH1: limitUrls(auditData.crawl.issues.missingH1),
            missingCanonical: limitUrls(auditData.crawl.issues.missingCanonical),
            externalCanonical: auditData.crawl.issues.externalCanonical.slice(0, issueUrlLimit),
            zeroInternalInlinks: auditData.crawl.issues.zeroInternalInlinks.slice(0, issueUrlLimit),
            duplicateTitles: createDuplicateSamples(auditData.crawl.issues.duplicateTitles),
            duplicateDescriptions: createDuplicateSamples(auditData.crawl.issues.duplicateDescriptions),
            duplicateH1: createDuplicateSamples(auditData.crawl.issues.duplicateH1),
          },
        }
      : null,
    yandex: auditData.yandex
      ? {
          summary: auditData.yandex.summary,
          activeDiagnostics: auditData.yandex.problems,
          indexing: auditData.yandex.indexing
            ? {
                sampleSize: auditData.yandex.indexing.sampleSize,
                statusCounts: auditData.yandex.indexing.statusCounts,
                historicalProblemUrls: auditData.yandex.indexing.problemUrls.slice(0, yandexItemLimit),
              }
            : null,
          inSearchSampleSize: auditData.yandex.inSearch?.sampleSize ?? null,
        }
      : null,
    crossAnalysis: crossAnalysis.available
      ? {
          summary: crossAnalysis.summary,
          historicalIndexingProblems: crossAnalysis.historicalIndexingProblems.slice(
            0,
            yandexItemLimit,
          ),
          parameterizedUrlsInSearch: {
            count: crossAnalysis.parameterizedUrlsInSearch.count,
            items: crossAnalysis.parameterizedUrlsInSearch.items.slice(0, yandexItemLimit),
          },
        }
      : {
          available: false,
          reason: crossAnalysis.reason,
        },
  };
}
