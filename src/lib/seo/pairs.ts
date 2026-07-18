import { getFormat } from "@/lib/formats/catalog";
import { canConvert } from "@/lib/formats/matrix";

/**
 * The conversions that get their own static landing page.
 *
 * This is a curated list, *not* the full supported matrix. Every supported
 * pair works in the app itself, but cross-multiplying the matrix would emit
 * hundreds of pages nobody searches for ("BMP to TIFF"), which bloats the
 * build, dilutes internal link equity and reads as doorway-page spam. These
 * are the conversions people actually type into a search box.
 */
const CURATED: ReadonlyArray<[from: string, to: string]> = [
  // Images — the highest-volume conversions on the web.
  ["heic", "jpg"],
  ["heic", "png"],
  ["png", "jpg"],
  ["jpg", "png"],
  ["png", "webp"],
  ["jpg", "webp"],
  ["webp", "png"],
  ["webp", "jpg"],
  ["avif", "jpg"],
  ["tiff", "jpg"],
  ["bmp", "jpg"],
  ["gif", "png"],
  ["svg", "png"],
  ["png", "ico"],
  ["png", "tiff"],
  ["jpg", "pdf"],
  ["png", "pdf"],

  // PDF.
  ["pdf", "jpg"],
  ["pdf", "png"],
  ["pdf", "txt"],

  // Documents.
  ["docx", "pdf"],
  ["docx", "html"],
  ["docx", "md"],
  ["docx", "txt"],
  ["md", "html"],
  ["md", "pdf"],
  ["html", "md"],
  ["html", "pdf"],
  ["txt", "pdf"],
  ["rtf", "txt"],

  // Spreadsheets.
  ["xlsx", "csv"],
  ["csv", "xlsx"],
  ["xls", "xlsx"],
  ["xlsx", "json"],
  ["ods", "xlsx"],
  ["tsv", "csv"],

  // Structured data.
  ["json", "yaml"],
  ["yaml", "json"],
  ["json", "xml"],
  ["xml", "json"],
  ["json", "csv"],
  ["csv", "json"],
  ["json", "toml"],
  ["toml", "json"],

  // Audio.
  ["mp3", "wav"],
  ["wav", "mp3"],
  ["m4a", "mp3"],
  ["flac", "mp3"],
  ["ogg", "mp3"],
  ["aac", "mp3"],
  ["opus", "mp3"],
  ["wav", "flac"],

  // Video.
  ["mp4", "mp3"],
  ["mp4", "webm"],
  ["mov", "mp4"],
  ["avi", "mp4"],
  ["mkv", "mp4"],
  ["webm", "mp4"],
  ["mp4", "gif"],
  ["mp4", "wav"],

  // Archives.
  ["zip", "tar"],
  ["tar", "zip"],
  ["gz", "zip"],
] as const;

export interface ConversionPair {
  from: string;
  to: string;
  /** URL segment, e.g. "heic-to-jpg". */
  slug: string;
}

/**
 * Curated pairs that the engine can genuinely perform.
 *
 * Filtering through `canConvert` means a page can never be generated for a
 * conversion the app would refuse — if support is dropped, the page disappears
 * from the build and the sitemap rather than becoming a dead end for visitors.
 */
export const CONVERSION_PAIRS: readonly ConversionPair[] = CURATED.filter(
  ([from, to]) => canConvert(from, to),
).map(([from, to]) => ({ from, to, slug: `${from}-to-${to}` }));

const BY_SLUG = new Map(CONVERSION_PAIRS.map((pair) => [pair.slug, pair]));

export function getPairBySlug(slug: string): ConversionPair | undefined {
  return BY_SLUG.get(slug);
}

/**
 * Related conversions for internal linking: same source first, then same
 * target, then same category. Internal links are how these pages pass
 * authority to one another instead of each sitting isolated.
 */
export function relatedPairs(pair: ConversionPair, limit = 6): ConversionPair[] {
  const sourceCategory = getFormat(pair.from)?.category;

  const score = (candidate: ConversionPair): number => {
    if (candidate.slug === pair.slug) return -1;
    if (candidate.from === pair.from) return 3;
    if (candidate.to === pair.to) return 2;
    if (getFormat(candidate.from)?.category === sourceCategory) return 1;
    return 0;
  };

  return [...CONVERSION_PAIRS]
    .map((candidate) => ({ candidate, rank: score(candidate) }))
    .filter((entry) => entry.rank > 0)
    .sort((a, b) => b.rank - a.rank)
    .slice(0, limit)
    .map((entry) => entry.candidate);
}
