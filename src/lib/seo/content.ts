import { getFormat, type FormatDef } from "@/lib/formats/catalog";
import type { Locale } from "@/lib/i18n/config";

import type { ConversionPair } from "./pairs";

/**
 * Per-pair page copy.
 *
 * Each page needs genuinely distinct text — near-duplicate pages across a
 * programmatic set are the fastest way to get the whole set discounted. The
 * intro and FAQ answers are therefore composed from facts specific to the two
 * formats involved (lossy vs lossless, what each is actually used for, why the
 * conversion is commonly wanted) rather than a template with the names swapped.
 */

interface FormatFacts {
  /** "a lossy photographic format" — completes "X is …". */
  summary: string;
  /** Why someone converts *away* from this format. */
  painPoint?: string;
  /** Why someone converts *to* this format. */
  benefit?: string;
}

const FACTS: Record<string, FormatFacts> = {
  jpg: {
    summary:
      "a lossy photographic format that every device and website understands",
    benefit:
      "it is the most universally supported image format there is, so a JPEG opens anywhere",
    painPoint:
      "it discards detail each time it is re-saved and cannot store transparency",
  },
  png: {
    summary:
      "a lossless format with full alpha transparency, built for graphics and screenshots",
    benefit:
      "nothing is thrown away, and transparency survives — the right choice for logos, icons and screenshots",
    painPoint: "photographic images stored as PNG are far larger than they need to be",
  },
  webp: {
    summary: "a modern format that compresses noticeably smaller than JPEG or PNG",
    benefit:
      "files typically land 25-35% smaller than an equivalent JPEG at the same visual quality, which is why it is a Core Web Vitals favourite",
    painPoint: "older software and some print workflows still refuse to open it",
  },
  heic: {
    summary:
      "the format iPhones use by default, built on HEVC compression",
    painPoint:
      "Windows, most browsers and a lot of web forms simply cannot open a HEIC file, which is why converting is usually the first thing people do with iPhone photos",
  },
  avif: {
    summary: "an AV1-based format with excellent compression",
    painPoint: "support outside recent browsers is still patchy",
  },
  gif: {
    summary: "an animated format limited to a 256-colour palette",
    benefit: "it animates and plays inline absolutely everywhere, with no video player needed",
    painPoint: "the 256-colour ceiling makes photographs look banded and dithered",
  },
  bmp: {
    summary: "an uncompressed Windows bitmap",
    painPoint: "files are enormous because nothing is compressed at all",
  },
  tiff: {
    summary: "a high-fidelity format used in print, scanning and archiving",
    benefit: "it preserves full quality and layers, which is what print and archival workflows expect",
    painPoint: "browsers cannot display TIFF, and the files are large",
  },
  ico: {
    summary: "the Windows icon container, holding several small sizes at once",
    benefit: "it is what browsers and Windows expect for favicons and app icons",
  },
  svg: {
    summary: "a vector format described in XML, so it scales to any size",
    painPoint:
      "it needs a renderer that understands the markup, and not every tool or social platform accepts it",
  },
  pdf: {
    summary: "a fixed-layout document format that looks identical everywhere",
    benefit: "layout, fonts and pagination are locked in, so the file looks the same on every device",
    painPoint: "the content is fixed, which makes editing or re-flowing it awkward",
  },
  docx: {
    summary: "the Microsoft Word document format",
    painPoint:
      "it needs Word or a compatible editor, and formatting can shift between them",
  },
  txt: {
    summary: "plain unformatted text",
    benefit: "it opens in literally any editor and will still be readable in fifty years",
    painPoint: "all formatting, images and structure are lost",
  },
  md: {
    summary: "Markdown — readable plain text with lightweight formatting",
    benefit: "it stays readable as source, versions cleanly in git, and converts to anything",
  },
  html: {
    summary: "the markup language of the web",
    benefit: "it opens in any browser and keeps structure, links and styling",
  },
  rtf: {
    summary: "Rich Text Format, an older interchange format for styled text",
    painPoint: "support is inconsistent and complex formatting often degrades",
  },
  xlsx: {
    summary: "the modern Excel workbook format",
    benefit: "formulas, multiple sheets and formatting are all preserved",
    painPoint: "it needs a spreadsheet application to read",
  },
  xls: {
    summary: "the legacy Excel format from Office 97-2003",
    painPoint: "it is long superseded and has tighter row and column limits",
  },
  csv: {
    summary: "comma-separated plain text, the lingua franca of tabular data",
    benefit: "essentially every database, spreadsheet and analysis tool imports it without complaint",
    painPoint: "it holds a single sheet with no formulas, types or formatting",
  },
  tsv: {
    summary: "tab-separated text, which avoids the comma-escaping problem",
    benefit: "tabs rarely appear inside fields, so quoting problems mostly disappear",
  },
  ods: {
    summary: "the OpenDocument spreadsheet used by LibreOffice",
    painPoint: "Excel's support for it is imperfect",
  },
  json: {
    summary: "the standard data interchange format for APIs and configuration",
    benefit: "every programming language parses it, and it maps directly onto nested data",
    painPoint: "it has no comments and is fussy to write by hand",
  },
  yaml: {
    summary: "an indentation-based configuration format designed to be readable",
    benefit: "it supports comments and is far easier to read and hand-edit than JSON",
    painPoint: "significant whitespace makes it easy to break in subtle ways",
  },
  xml: {
    summary: "a verbose, strongly-structured markup format",
    benefit: "it is what many enterprise and legacy systems still require",
    painPoint: "it is considerably more verbose than JSON or YAML",
  },
  toml: {
    summary: "a configuration format designed to be obvious and unambiguous",
    benefit: "it is explicit and hard to misread, which is why Rust and Python tooling adopted it",
  },
  mp3: {
    summary: "the universally compatible lossy audio format",
    benefit: "it plays on every device ever made, which no other audio format can claim",
    painPoint: "it is lossy, so quality is permanently reduced",
  },
  wav: {
    summary: "uncompressed PCM audio",
    benefit: "it is completely lossless and is what editing and mastering software expects",
    painPoint: "files are roughly ten times larger than an equivalent MP3",
  },
  flac: {
    summary: "lossless compressed audio",
    benefit: "it halves the size of a WAV without discarding a single sample",
    painPoint: "not every portable player or car stereo supports it",
  },
  ogg: { summary: "an open, patent-free lossy audio format" },
  aac: {
    summary: "the successor to MP3, used by Apple and in most video",
    benefit: "it sounds better than MP3 at the same bitrate",
  },
  m4a: {
    summary: "an MPEG-4 audio container, usually holding AAC",
    painPoint: "some older players and tools do not recognise the extension",
  },
  opus: {
    summary: "a modern codec built for speech and low bitrates",
    benefit: "it is remarkably efficient, especially for voice",
    painPoint: "support outside browsers and messaging apps is thin",
  },
  mp4: {
    summary: "the default video container almost everything plays",
    benefit: "it plays on every phone, browser, TV and editor without conversion",
  },
  webm: {
    summary: "an open video format built for the web",
    benefit: "it is royalty-free and streams efficiently in browsers",
    painPoint: "native support outside browsers is limited",
  },
  mov: {
    summary: "Apple's QuickTime container, produced by iPhones and Macs",
    painPoint: "support outside the Apple ecosystem is inconsistent",
  },
  avi: {
    summary: "an older Microsoft video container",
    painPoint: "it is dated, produces large files and lacks modern codec support",
  },
  mkv: {
    summary: "a flexible container that can hold almost any stream",
    painPoint: "many devices and browsers will not play it directly",
  },
  zip: {
    summary: "the ubiquitous compressed archive format",
    benefit: "every operating system opens it with no extra software",
  },
  tar: {
    summary: "the Unix archive format, which bundles without compressing",
    benefit: "it preserves Unix permissions and is the expected format in most Linux tooling",
  },
  gz: {
    summary: "gzip compression, usually wrapped around a tar archive",
    benefit: "it compresses well and is the standard on Unix systems",
  },
};

function describe(format: FormatDef): string {
  return FACTS[format.id]?.summary ?? `the ${format.label} format`;
}

export interface PairContent {
  title: string;
  description: string;
  heading: string;
  intro: string;
  faq: Array<{ question: string; answer: string }>;
}

export function buildPairContent(
  pair: ConversionPair,
  locale: Locale,
): PairContent {
  const source = getFormat(pair.from);
  const target = getFormat(pair.to);

  if (!source || !target) {
    throw new Error(`Unknown formats in pair "${pair.slug}".`);
  }

  const FROM = pair.from.toUpperCase();
  const TO = pair.to.toUpperCase();

  if (locale === "ar") {
    return {
      title: `تحويل ${FROM} إلى ${TO} — مجانًا وداخل المتصفح`,
      description: `حوّل ملفات ${FROM} إلى ${TO} مباشرة في متصفحك. بدون رفع، بدون تسجيل، وملفاتك لا تغادر جهازك.`,
      heading: `تحويل ${FROM} إلى ${TO}`,
      intro: `حوّل ملفات ${FROM} إلى صيغة ${TO} دون رفع أي شيء إلى خادم. تجري العملية بالكامل داخل متصفحك باستخدام WebAssembly، لذا تبقى ملفاتك على جهازك — وهو أمر مهم بشكل خاص للمستندات والصور الشخصية.`,
      faq: [
        {
          question: `هل ملفاتي تُرفع إلى خادم؟`,
          answer: `لا. يجري التحويل بالكامل داخل متصفحك، ولا يغادر ملف ${FROM} جهازك أبدًا.`,
        },
        {
          question: `هل هناك حد لحجم الملف؟`,
          answer: `لا يوجد حد ثابت، لأن المعالجة تتم على جهازك. الملفات الكبيرة جدًا تعتمد على ذاكرة جهازك المتاحة.`,
        },
        {
          question: `هل الخدمة مجانية؟`,
          answer: `نعم، مجانية تمامًا وبدون حساب. لا يوجد خادم لتشغيله، لذا لا توجد تكلفة تُمرَّر إليك.`,
        },
      ],
    };
  }

  const sourcePain = FACTS[pair.from]?.painPoint;
  const targetBenefit = FACTS[pair.to]?.benefit;

  // The middle sentence is what makes each page genuinely different: it states
  // the actual reason this specific conversion is wanted.
  const reason = [
    sourcePain ? `${FROM} is ${describe(source)}, but ${sourcePain}.` : "",
    targetBenefit ? `Converting to ${TO} solves that — ${targetBenefit}.` : "",
  ]
    .filter(Boolean)
    .join(" ");

  return {
    title: `Convert ${FROM} to ${TO} — free, private, in your browser`,
    description: `Convert ${FROM} files to ${TO} instantly in your browser. No uploads, no sign-up, no watermarks — your files never leave your device.`,
    heading: `Convert ${FROM} to ${TO}`,
    intro:
      `${reason} ` +
      `Drop your ${FROM} ${source.category === "image" ? "images" : "files"} below and they are converted right here in the browser — nothing is uploaded to a server.`,
    faq: [
      {
        question: `Are my ${FROM} files uploaded anywhere?`,
        answer: `No. The conversion runs entirely inside your browser using WebAssembly. Your ${FROM} file never leaves your device, and there is no server for it to be sent to.`,
      },
      {
        question: `Is there a file size limit?`,
        answer: `There is no fixed limit, because your own machine does the work rather than a shared server. Very large files are bounded by your device's available memory${source.category === "video" ? "; large videos can take a while, since browser-based video encoding is slower than a native app" : ""}.`,
      },
      {
        question: `Will converting to ${TO} reduce the quality?`,
        answer: target.id === "png" || target.id === "flac" || target.id === "wav" || target.id === "tiff"
          ? `No. ${TO} is lossless, so nothing is discarded during the conversion.`
          : `${TO} is a lossy format, so some data is discarded to save space. You can raise the quality setting before converting if you want to keep more detail.`,
      },
      {
        question: `Does it work offline?`,
        answer: `Yes. Install OmniConvert as an app and the conversion engines are cached on your device, so ${FROM} to ${TO} keeps working with no connection at all.`,
      },
    ],
  };
}
