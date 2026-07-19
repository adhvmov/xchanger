import { ConvertError } from "./types";

/**
 * Readers for the zipped-XML office formats: ODT, ODP and PPTX.
 *
 * All three are ZIP containers holding XML, so they can be read with fflate
 * plus a parser we already ship — no new engine. What comes out is structured
 * HTML rather than a pixel-faithful rendering: headings, paragraphs, lists and
 * slide titles survive; theme graphics and exact layout do not. That limit is
 * declared on each format in the catalog rather than discovered by the user.
 *
 * (The legacy .doc/.ppt formats are OLE2 binaries, a completely different
 * container, and have no viable client-side parser at all.)
 */

const decoder = new TextDecoder();

async function readZipEntry(
  buffer: ArrayBuffer,
  predicate: (name: string) => boolean,
): Promise<{ name: string; text: string } | undefined> {
  const { unzipSync } = await import("fflate");

  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(buffer));
  } catch {
    throw new ConvertError(
      "This file is not a readable Office package — it may be damaged.",
      "decode-failed",
    );
  }

  for (const [name, bytes] of Object.entries(files)) {
    if (predicate(name)) return { name, text: decoder.decode(bytes) };
  }
  return undefined;
}

/** All entries matching a predicate, sorted naturally (slide2 before slide10). */
async function readZipEntries(
  buffer: ArrayBuffer,
  predicate: (name: string) => boolean,
): Promise<Array<{ name: string; text: string }>> {
  const { unzipSync } = await import("fflate");

  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(buffer));
  } catch {
    throw new ConvertError(
      "This file is not a readable Office package — it may be damaged.",
      "decode-failed",
    );
  }

  return Object.entries(files)
    .filter(([name]) => predicate(name))
    .map(([name, bytes]) => ({ name, text: decoder.decode(bytes) }))
    .sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true }),
    );
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Pulls the text out of an XML fragment, honouring explicit line breaks. */
function textOf(xml: string): string {
  return xml
    .replace(/<text:line-break\s*\/>/g, "\n")
    .replace(/<a:br\s*\/>/g, "\n")
    .replace(/<text:tab\s*\/>/g, "\t")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .trim();
}

// ------------------------------------------------------------------- ODT

/**
 * ODT body content lives in content.xml as `text:h` (headings, with an
 * outline level) and `text:p` (paragraphs), plus `text:list` for lists.
 */
export async function odtToHtml(buffer: ArrayBuffer): Promise<string> {
  const entry = await readZipEntry(buffer, (name) => name === "content.xml");
  if (!entry) {
    throw new ConvertError(
      "This ODT file has no content.xml and cannot be read.",
      "decode-failed",
    );
  }

  const body = entry.text.match(
    /<office:body[^>]*>([\s\S]*?)<\/office:body>/,
  )?.[1];
  if (!body) {
    throw new ConvertError("This ODT file appears to be empty.", "decode-failed");
  }

  const parts: string[] = [];
  // Headings and paragraphs interleave, so they are matched in document order
  // rather than gathered separately.
  const blockPattern =
    /<text:(h|p)\b([^>]*)>([\s\S]*?)<\/text:\1>|<text:(h|p)\b[^>]*\/>/g;

  for (const match of body.matchAll(blockPattern)) {
    const tag = match[1];
    const attrs = match[2] ?? "";
    const inner = match[3] ?? "";
    const content = escapeHtml(textOf(inner));

    if (content === "") {
      parts.push("<p></p>");
      continue;
    }

    if (tag === "h") {
      const level = Number(
        attrs.match(/text:outline-level\s*=\s*"(\d+)"/)?.[1] ?? 1,
      );
      const clamped = Math.min(6, Math.max(1, level));
      parts.push(`<h${clamped}>${content}</h${clamped}>`);
    } else {
      parts.push(`<p>${content.replace(/\n/g, "<br>")}</p>`);
    }
  }

  if (parts.length === 0) {
    throw new ConvertError(
      "No readable text was found in this ODT file.",
      "decode-failed",
    );
  }

  return parts.join("\n");
}

// --------------------------------------------------------- PPTX and ODP

/** One slide's worth of extracted text. */
interface Slide {
  title: string;
  lines: string[];
}

function slidesToHtml(slides: Slide[]): string {
  return slides
    .map((slide, index) => {
      const heading = slide.title || `Slide ${index + 1}`;
      const body = slide.lines
        .filter((line) => line && line !== slide.title)
        .map((line) => `<li>${escapeHtml(line)}</li>`)
        .join("\n");

      return [
        `<section>`,
        `<h2>${escapeHtml(heading)}</h2>`,
        body ? `<ul>\n${body}\n</ul>` : "",
        `</section>`,
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n<hr>\n");
}

/** PPTX slides are ppt/slides/slideN.xml; text sits in `a:t` runs per `a:p`. */
export async function pptxToHtml(buffer: ArrayBuffer): Promise<string> {
  const entries = await readZipEntries(buffer, (name) =>
    /^ppt\/slides\/slide\d+\.xml$/.test(name),
  );

  if (entries.length === 0) {
    throw new ConvertError(
      "No slides were found in this PowerPoint file.",
      "decode-failed",
    );
  }

  const slides: Slide[] = entries.map((entry) => {
    const lines: string[] = [];
    for (const paragraph of entry.text.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)) {
      const runs = [...paragraph[1].matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)]
        .map((run) => run[1])
        .join("");
      const line = textOf(runs);
      if (line) lines.push(line);
    }
    return { title: lines[0] ?? "", lines };
  });

  return slidesToHtml(slides);
}

/** ODP keeps every slide in content.xml as `draw:page` elements. */
export async function odpToHtml(buffer: ArrayBuffer): Promise<string> {
  const entry = await readZipEntry(buffer, (name) => name === "content.xml");
  if (!entry) {
    throw new ConvertError(
      "This ODP file has no content.xml and cannot be read.",
      "decode-failed",
    );
  }

  const pages = [
    ...entry.text.matchAll(/<draw:page\b[^>]*>([\s\S]*?)<\/draw:page>/g),
  ];

  if (pages.length === 0) {
    throw new ConvertError(
      "No slides were found in this presentation.",
      "decode-failed",
    );
  }

  const slides: Slide[] = pages.map((page) => {
    const lines: string[] = [];
    for (const paragraph of page[1].matchAll(
      /<text:p\b[^>]*>([\s\S]*?)<\/text:p>/g,
    )) {
      const line = textOf(paragraph[1]);
      if (line) lines.push(line);
    }
    return { title: lines[0] ?? "", lines };
  });

  return slidesToHtml(slides);
}
