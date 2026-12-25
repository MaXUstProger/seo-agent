export function collectAbsoluteUrls(value: unknown): string[] {
  const urls = new Set<string>();
  const visited = new Set<object>();

  function visit(current: unknown): void {
    if (typeof current === "string") {
      if (isAbsoluteUrl(current)) {
        urls.add(current);
      }
      return;
    }

    if (typeof current !== "object" || current === null || visited.has(current)) {
      return;
    }

    visited.add(current);
    if (Array.isArray(current)) {
      current.forEach(visit);
    } else {
      Object.values(current).forEach(visit);
    }
  }

  visit(value);
  return [...urls];
}

export function restoreKnownUrls(text: string, sourceUrls: string[]) {
  return sourceUrls
    .map((url) => ({ url, compact: compactUrl(url) }))
    .filter(({ compact }) => compact.length > 10)
    .sort((left, right) => right.compact.length - left.compact.length)
    .reduce((restored, { url, compact }) => restored.split(compact).join(url), text);
}

function compactUrl(url: string) {
  return url.replace(/[/?#]/g, "");
}

function isAbsoluteUrl(value: string) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}
