import { join } from "node:path";

import { createCrawlAuditData, type CrawlAuditData } from "@/lib/audit-data";
import { parseInternalAllCsv, type CrawledPage } from "@/lib/screaming-frog-csv";
import { runScreamingFrogCrawl } from "@/lib/screaming-frog";
import { analyzePages, type SeoAnalysis } from "@/lib/seo-analysis";

export type CrawlAuditSuccess = {
  success: true;
  message: "Crawl completed";
  url: string;
  limit: 50;
  crawlLimitApplied: true;
  outputFolder: string;
  files: string[];
  analysis: SeoAnalysis;
};

export type CrawlAuditFailure = {
  success: false;
  message: string;
  url?: string;
  limit?: number;
  crawlLimitApplied?: false;
  outputFolder?: string;
  files?: string[];
  error?: string;
};

export type CrawlAuditExecution =
  | { ok: true; response: CrawlAuditSuccess; crawlData: CrawlAuditData; pages: CrawledPage[] }
  | { ok: false; response: CrawlAuditFailure; status: number };

export function validateAuditRequest(url: unknown, limit: unknown) {
  if (
    typeof url !== "string" ||
    !isValidUrl(url) ||
    typeof limit !== "number" ||
    !Number.isFinite(limit) ||
    limit <= 0
  ) {
    return { ok: false as const, message: "Invalid audit request", status: 400 };
  }

  if (limit !== 50) {
    return {
      ok: false as const,
      message: "Only a crawl limit of 50 is supported right now",
      status: 400,
    };
  }

  return { ok: true as const, url: url.trim(), limit: 50 as const };
}

export async function runCrawlAudit(url: string, limit: 50): Promise<CrawlAuditExecution> {
  try {
    const crawl = await runScreamingFrogCrawl(url);

    if (crawl.spawnError) {
      return failure("Unable to start Screaming Frog CLI", 500, url, limit, crawl.outputFolder, crawl.files, crawl.spawnError);
    }

    if (crawl.exitCode !== 0) {
      return failure("Screaming Frog crawl failed", 502, url, limit, crawl.outputFolder, crawl.files);
    }

    if (!crawl.internalAllCsv) {
      return failure("Crawl completed, but Internal:All CSV was not found", 502, url, limit, crawl.outputFolder, crawl.files);
    }

    const pages = await parseInternalAllCsv(join(crawl.outputFolder, crawl.internalAllCsv));
    const analysis = analyzePages(pages, url);
    const response: CrawlAuditSuccess = {
      success: true,
      message: "Crawl completed",
      url,
      limit,
      crawlLimitApplied: true,
      outputFolder: crawl.outputFolder,
      files: crawl.files,
      analysis,
    };

    return { ok: true, response, crawlData: createCrawlAuditData(url, pages, analysis), pages };
  } catch (error) {
    return failure(
      "Unable to prepare Screaming Frog crawl",
      500,
      url,
      limit,
      undefined,
      undefined,
      error instanceof Error ? error.message : "Unknown error",
    );
  }
}

function failure(
  message: string,
  status: number,
  url?: string,
  limit?: number,
  outputFolder?: string,
  files?: string[],
  error?: string,
): CrawlAuditExecution {
  return {
    ok: false,
    status,
    response: {
      success: false,
      message,
      ...(url ? { url } : {}),
      ...(limit ? { limit, crawlLimitApplied: false } : {}),
      ...(outputFolder ? { outputFolder } : {}),
      ...(files ? { files } : {}),
      ...(error ? { error } : {}),
    },
  };
}

function isValidUrl(url: string) {
  if (url.trim().length === 0) {
    return false;
  }

  try {
    const parsedUrl = new URL(url);
    return parsedUrl.protocol === "http:" || parsedUrl.protocol === "https:";
  } catch {
    return false;
  }
}
