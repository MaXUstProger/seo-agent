import { readFile } from "node:fs/promises";

const requiredHeaders = [
  "Address",
  "Status Code",
  "Content Type",
  "Indexability",
  "Indexability Status",
  "Title 1",
  "Title 1 Length",
  "Meta Description 1",
  "Meta Description 1 Length",
  "H1-1",
  "Canonical Link Element 1",
  "Inlinks",
  "Unique Inlinks",
  "Outlinks",
  "Unique Outlinks",
];

export type CrawledPage = {
  url: string;
  statusCode: number | null;
  contentType: string;
  indexability: string;
  indexabilityStatus: string;
  title: string;
  titleLength: number | null;
  description: string;
  descriptionLength: number | null;
  h1: string;
  canonical: string;
  inlinks: number | null;
  uniqueInlinks: number | null;
  outlinks: number | null;
  uniqueOutlinks: number | null;
};

export async function parseInternalAllCsv(filePath: string): Promise<CrawledPage[]> {
  const csv = await readFile(filePath, "utf8");
  const rows = parseCsv(csv);
  const headers = rows.shift();

  if (!headers) {
    return [];
  }

  const normalizedHeaders = headers.map((header, index) =>
    index === 0 ? header.replace(/^\uFEFF/, "") : header,
  );
  const missingHeaders = requiredHeaders.filter((header) => !normalizedHeaders.includes(header));

  if (missingHeaders.length > 0) {
    throw new Error(`Internal:All CSV is missing required columns: ${missingHeaders.join(", ")}`);
  }

  return rows
    .map((row) => createPage(normalizedHeaders, row))
    .filter((page): page is CrawledPage => page !== null);
}

function parseCsv(input: string): string[][] {
  const rows: string[][] = [];
  let currentField = "";
  let currentRow: string[] = [];
  let isQuoted = false;

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];

    if (isQuoted) {
      if (character === '"' && input[index + 1] === '"') {
        currentField += '"';
        index += 1;
      } else if (character === '"') {
        isQuoted = false;
      } else {
        currentField += character;
      }

      continue;
    }

    if (character === '"') {
      isQuoted = true;
    } else if (character === ",") {
      currentRow.push(currentField);
      currentField = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && input[index + 1] === "\n") {
        index += 1;
      }

      currentRow.push(currentField);
      rows.push(currentRow);
      currentField = "";
      currentRow = [];
    } else {
      currentField += character;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows;
}

function createPage(headers: string[], row: string[]): CrawledPage | null {
  const values = new Map(headers.map((header, index) => [header, row[index] ?? ""]));
  const url = getValue(values, "Address").trim();

  if (!url) {
    return null;
  }

  return {
    url,
    statusCode: toNumber(getValue(values, "Status Code")),
    contentType: getValue(values, "Content Type"),
    indexability: getValue(values, "Indexability"),
    indexabilityStatus: getValue(values, "Indexability Status"),
    title: getValue(values, "Title 1"),
    titleLength: toNumber(getValue(values, "Title 1 Length")),
    description: getValue(values, "Meta Description 1"),
    descriptionLength: toNumber(getValue(values, "Meta Description 1 Length")),
    h1: getValue(values, "H1-1"),
    canonical: getValue(values, "Canonical Link Element 1"),
    inlinks: toNumber(getValue(values, "Inlinks")),
    uniqueInlinks: toNumber(getValue(values, "Unique Inlinks")),
    outlinks: toNumber(getValue(values, "Outlinks")),
    uniqueOutlinks: toNumber(getValue(values, "Unique Outlinks")),
  };
}

function getValue(values: Map<string, string>, header: string) {
  return values.get(header) ?? "";
}

function toNumber(value: string): number | null {
  const normalized = value.trim().replace(/,/g, "");

  if (!normalized) {
    return null;
  }

  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
}
