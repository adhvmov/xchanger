import type { Locale } from "@/lib/i18n/config";
import { TOOLS, type ToolId } from "@/lib/tools/registry";

/**
 * Landing pages for the tools.
 *
 * These target far higher search volume than most conversion pairs — "compress
 * image", "remove background" and "merge pdf" are among the most-searched file
 * tasks there are — so each gets its own page with copy specific to what the
 * tool actually does and honest about what it does not.
 */

export interface ToolPageContent {
  slug: string;
  tool: ToolId;
  title: string;
  description: string;
  heading: string;
  intro: string;
  faq: Array<{ question: string; answer: string }>;
}

/** Slug per tool. Chosen to match how people actually search. */
const SLUGS: Partial<Record<ToolId, string>> = {
  compress: "compress-image",
  "remove-background": "remove-background",
  "strip-metadata": "remove-exif-metadata",
  watermark: "add-watermark",
  transform: "rotate-image",
  ocr: "image-to-text-ocr",
  "pdf-compress": "compress-pdf",
  "pdf-merge": "merge-pdf",
  "pdf-split": "split-pdf",
  "pdf-rotate": "rotate-pdf",
  "pdf-extract": "extract-pdf-pages",
};

const PRIVACY_ANSWER_EN =
  "No. Everything runs inside your browser using WebAssembly — there is no server to upload to, and your file never leaves your device. You can even disconnect from the internet after the page loads and it still works.";

const PRIVACY_ANSWER_AR =
  "لا. كل شيء يجري داخل متصفحك عبر WebAssembly — لا يوجد خادم لرفع الملفات إليه، وملفك لا يغادر جهازك أبدًا. بل يمكنك قطع الاتصال بالإنترنت بعد تحميل الصفحة وسيظل يعمل.";

const EN: Partial<Record<ToolId, Omit<ToolPageContent, "slug" | "tool">>> = {
  compress: {
    title: "Compress images without losing quality — free and private",
    description:
      "Shrink JPEG, PNG, WebP and AVIF files in your browser. Lossless mode keeps every pixel identical. No uploads, no sign-up, no watermarks.",
    heading: "Compress images",
    intro:
      "Most compressors force you to choose between a small file and a good-looking one. Lossless mode does neither — it re-packs the file so the decoded image is pixel-for-pixel identical to what you started with, and only the wasted bytes go. Typical PNGs lose 20-70% of their size with nothing else changed. If you need it smaller still, the lossy modes say exactly what they cost.",
    faq: [
      {
        question: "Does compressing really not lose any quality?",
        answer:
          "In lossless mode, no — and that is a testable claim, not a slogan. The image is re-encoded with better compression settings and then optimised with oxipng; decoding the result gives back exactly the same pixels. The Balanced and Smallest modes are lossy and are labelled as such.",
      },
      {
        question: "Are my images uploaded to a server?",
        answer: PRIVACY_ANSWER_EN,
      },
      {
        question: "Which format should I compress to?",
        answer:
          "WebP is usually 25-35% smaller than JPEG at the same visual quality and is supported everywhere that matters today. AVIF is smaller still but slower to encode. If the file has to open in older software, keep it as JPEG or PNG.",
      },
      {
        question: "Is there a file size limit?",
        answer:
          "No fixed limit — your own machine does the work rather than a shared server. Very large images are bounded only by your device's memory.",
      },
    ],
  },
  "remove-background": {
    title: "Remove image background — free, private, in your browser",
    description:
      "Erase a plain background to transparency and download a PNG. Runs entirely in your browser; your image is never uploaded.",
    heading: "Remove image background",
    intro:
      "This erases the background inwards from the edges of the image, which makes it well suited to product shots, logos, screenshots and anything on a plain or near-plain backdrop. Because it works from the border rather than matching a colour globally, a white shirt in the middle of the photo survives even when the background is also white. A busy photographic background will not separate cleanly — that needs a segmentation model, and this deliberately runs with no multi-megabyte download.",
    faq: [
      {
        question: "What kind of images does this work best on?",
        answer:
          "Anything on a solid or near-solid background: product photography, logos, icons, screenshots, scanned documents. Raise the tolerance if the backdrop has a slight gradient or JPEG noise.",
      },
      {
        question: "Is my photo uploaded anywhere?",
        answer: PRIVACY_ANSWER_EN,
      },
      {
        question: "What format do I get back?",
        answer:
          "A PNG, because it is the universally supported format that stores transparency. JPEG cannot hold an alpha channel, so a background removed to JPEG would simply come back white.",
      },
    ],
  },
  "strip-metadata": {
    title: "Remove EXIF metadata from photos — free and private",
    description:
      "Strip GPS location, camera details and timestamps from JPEG and PNG images without touching the pixels. Runs entirely in your browser.",
    heading: "Remove photo metadata",
    intro:
      "Photos from a phone routinely carry the exact GPS coordinates where they were taken, the device serial number and a precise timestamp — all of it travelling with the file when you post or send it. This strips those fields out by rewriting the container and copying the image data across byte for byte, so the picture itself is completely unchanged. The usual advice of \"just screenshot it\" also removes metadata, but re-compresses the whole image; this does not.",
    faq: [
      {
        question: "Does removing metadata change how the photo looks?",
        answer:
          "Not at all. Only the metadata segments are dropped; the compressed image data is copied across unmodified, so the result decodes to exactly the same pixels.",
      },
      {
        question: "What exactly gets removed?",
        answer:
          "For JPEG: EXIF, GPS, IPTC, Photoshop data and comment segments. For PNG: text, timestamp and other non-essential chunks. Colour-profile data needed to display the image correctly is kept.",
      },
      { question: "Is the photo uploaded?", answer: PRIVACY_ANSWER_EN },
    ],
  },
  ocr: {
    title: "Image to text (OCR) — free, private, in your browser",
    description:
      "Extract text from images and scanned PDFs. Supports English and Arabic. No uploads — the OCR engine runs on your device.",
    heading: "Extract text from images",
    intro:
      "Optical character recognition reads printed text out of a photo, screenshot or scanned PDF and hands it back as plain text you can edit and search. Unlike most online OCR, the recognition engine and its language data are served from this site and run on your machine — so a scanned contract or ID never gets uploaded to anyone. It works best on reasonably sharp, level text.",
    faq: [
      {
        question: "Which languages are supported?",
        answer:
          "English and Arabic. Each language pack loads once on first use and is then cached, so subsequent documents work offline.",
      },
      {
        question: "Is my scanned document uploaded?",
        answer: PRIVACY_ANSWER_EN,
      },
      {
        question: "Why is some text misread?",
        answer:
          "OCR accuracy depends on resolution, contrast and how level the text sits. A sharp, straight, high-contrast scan reads far better than a skewed phone photo of a page. Handwriting is not supported.",
      },
    ],
  },
  "pdf-compress": {
    title: "Compress PDF — free, private, in your browser",
    description:
      "Shrink PDF files by re-encoding pages. Runs entirely in your browser — your document is never uploaded.",
    heading: "Compress PDF",
    intro:
      "This re-renders each page at a lower resolution and re-encodes it, which reliably produces a much smaller file for scanned or image-heavy documents. It is a blunt instrument and worth being clear about: the page text becomes an image, so it is no longer selectable or searchable. For a PDF that is mostly text the original is usually already smaller, and in that case you simply get the original back rather than something worse.",
    faq: [
      {
        question: "Will the text still be selectable?",
        answer:
          "No. Pages are re-rendered as images, which is what makes the saving possible. If you need selectable text, keep the original — for a text PDF it is almost certainly the smaller file anyway.",
      },
      { question: "Is my PDF uploaded?", answer: PRIVACY_ANSWER_EN },
      {
        question: "What if compression makes the file bigger?",
        answer:
          "Then you get the original back untouched. Re-rendering a text-only PDF produces something larger, and handing that over would defeat the point.",
      },
    ],
  },
  "pdf-merge": {
    title: "Merge PDF files — free, private, in your browser",
    description:
      "Combine several PDFs into one. Pages are copied intact, so text stays selectable. Nothing is uploaded.",
    heading: "Merge PDF files",
    intro:
      "Drop in several PDFs and combine them into a single document, in queue order. Pages are copied across with their content streams intact rather than re-rendered, so text stays selectable, links keep working and quality is untouched. Everything happens on your device, which matters when the documents are contracts, statements or anything else you would rather not hand to a website.",
    faq: [
      {
        question: "Does merging reduce quality?",
        answer:
          "No. Pages are copied structurally, not re-rendered, so the merged file is as sharp as the originals and the text remains selectable.",
      },
      { question: "Are my PDFs uploaded?", answer: PRIVACY_ANSWER_EN },
      {
        question: "What order do the pages come out in?",
        answer:
          "The order the files appear in the queue. Add them in the order you want them combined.",
      },
    ],
  },
  "pdf-split": {
    title: "Split PDF into separate pages — free and private",
    description:
      "Turn a multi-page PDF into one file per page, in your browser. No uploads, no sign-up.",
    heading: "Split a PDF",
    intro:
      "Produces one PDF per page, numbered so they sort correctly in a file manager, and hands them back as a ZIP. Pages are copied rather than re-rendered, so each one keeps the original quality and selectable text. If you only want a range rather than every page, use Extract pages instead.",
    faq: [
      {
        question: "Can I extract just a few pages instead?",
        answer:
          "Yes — choose Extract pages and give a start and end page. Split is for when you want every page as its own file.",
      },
      { question: "Is my PDF uploaded?", answer: PRIVACY_ANSWER_EN },
    ],
  },
  "pdf-rotate": {
    title: "Rotate PDF pages — free, private, in your browser",
    description:
      "Turn every page of a PDF 90°, 180° or 270° and save it. Runs entirely in your browser.",
    heading: "Rotate a PDF",
    intro:
      "Fixes a PDF that was scanned sideways or upside down. The rotation is written into the document structure rather than re-rendering the pages, so nothing is re-compressed and the text stays selectable. Rotation is applied on top of whatever the page already had, so the result matches what you actually see in a viewer.",
    faq: [
      {
        question: "Does rotating reduce quality?",
        answer:
          "No. Only a page attribute changes; the page content is untouched, so there is no re-compression at all.",
      },
      { question: "Is my PDF uploaded?", answer: PRIVACY_ANSWER_EN },
    ],
  },
  "pdf-extract": {
    title: "Extract pages from a PDF — free and private",
    description:
      "Keep only the pages you need from a PDF, in your browser. No uploads, no watermarks.",
    heading: "Extract PDF pages",
    intro:
      "Give a start and end page and get back a PDF containing just that range. Pages are copied with their content intact, so text stays selectable and quality is unchanged. Useful for pulling a single chapter, invoice or signed page out of a longer document without handing the whole thing to a website.",
    faq: [
      {
        question: "Do the extracted pages lose quality?",
        answer:
          "No. Pages are copied structurally rather than re-rendered, so they are identical to the originals.",
      },
      { question: "Is my PDF uploaded?", answer: PRIVACY_ANSWER_EN },
    ],
  },
  watermark: {
    title: "Add a watermark to images — free, private, in your browser",
    description:
      "Overlay text across an image, with control over position, size, colour and opacity. Nothing is uploaded.",
    heading: "Add a watermark",
    intro:
      "Overlay text such as CONFIDENTIAL or DRAFT across an image, either in a corner or tiled diagonally across the whole picture. The size is set relative to the image, so the same settings look right on a thumbnail and on a 6000-pixel photo. Everything happens on your device — which is rather the point when the thing you are marking is a document you do not want circulating.",
    faq: [
      {
        question: "Can I use an image as the watermark instead of text?",
        answer:
          "Not yet — text only for now, with adjustable colour, size, opacity and position, including a diagonal tiled mode that is hard to crop out.",
      },
      { question: "Is my image uploaded?", answer: PRIVACY_ANSWER_EN },
    ],
  },
  transform: {
    title: "Rotate and flip images — free, private, in your browser",
    description:
      "Rotate an image in 90° steps or mirror it, then download. Runs entirely in your browser.",
    heading: "Rotate or flip an image",
    intro:
      "Rotate in 90° steps or mirror horizontally and vertically. Handy for photos that came off a camera in the wrong orientation, or scans that need straightening. Runs on your device, so nothing is uploaded.",
    faq: [
      {
        question: "Does rotating lose quality?",
        answer:
          "The image is re-encoded, so a lossy format like JPEG is re-compressed once. Choose a high quality setting, or work in PNG to avoid any loss at all.",
      },
      { question: "Is my image uploaded?", answer: PRIVACY_ANSWER_EN },
    ],
  },
};

/** Arabic pages carry translated copy rather than machine-swapped English. */
const AR_TITLES: Partial<Record<ToolId, { title: string; heading: string; intro: string }>> = {
  compress: {
    title: "ضغط الصور دون فقدان الجودة — مجانًا وداخل المتصفح",
    heading: "ضغط الصور",
    intro:
      "الوضع بلا فقدان يعيد ترتيب بيانات الصورة فقط، فتبقى البكسلات مطابقة تمامًا للأصل ولا يُفقد سوى البايتات الزائدة. صور PNG تفقد عادةً بين 20% و70% من حجمها دون أي تغيير آخر. وإن أردت حجمًا أصغر، فالأوضاع الأخرى تذكر بوضوح ما تتنازل عنه.",
  },
  "remove-background": {
    title: "إزالة خلفية الصورة — مجانًا وبخصوصية تامة",
    heading: "إزالة خلفية الصورة",
    intro:
      "تُزال الخلفية بدءًا من حواف الصورة إلى الداخل، ما يجعلها مناسبة لصور المنتجات والشعارات ولقطات الشاشة وكل ما له خلفية بلون واحد أو قريب من ذلك. الخلفيات الفوتوغرافية المزدحمة لن تُفصل بنظافة.",
  },
  "strip-metadata": {
    title: "إزالة بيانات EXIF من الصور — مجانًا وبخصوصية",
    heading: "إزالة بيانات الصورة",
    intro:
      "تحمل صور الهاتف عادةً إحداثيات GPS الدقيقة ورقم الجهاز وتوقيتًا مضبوطًا، وكلها تنتقل مع الملف عند مشاركته. تُزال هذه الحقول دون المساس بالصورة نفسها إطلاقًا.",
  },
  ocr: {
    title: "استخراج النص من الصور (OCR) — مجانًا وداخل المتصفح",
    heading: "استخراج النص من الصور",
    intro:
      "يقرأ النص المطبوع من الصور وملفات PDF الممسوحة ضوئيًا ويعيده نصًا قابلًا للتحرير والبحث. محرك التعرّف وبيانات اللغة تعمل على جهازك، فلا يُرفع أي مستند.",
  },
  "pdf-compress": {
    title: "ضغط ملفات PDF — مجانًا وداخل المتصفح",
    heading: "ضغط ملف PDF",
    intro:
      "يعيد رسم كل صفحة بدقة أقل، ما يقلّص حجم المستندات الممسوحة ضوئيًا بشكل كبير. لاحظ أن النص يتحول إلى صورة فلا يبقى قابلًا للتحديد.",
  },
  "pdf-merge": {
    title: "دمج ملفات PDF — مجانًا وبخصوصية تامة",
    heading: "دمج ملفات PDF",
    intro:
      "ادمج عدة ملفات PDF في مستند واحد. تُنسخ الصفحات كما هي دون إعادة رسم، فيبقى النص قابلًا للتحديد وتبقى الجودة كما هي.",
  },
};

export const TOOL_PAGES: readonly ToolPageContent[] = TOOLS.flatMap((tool) => {
  const slug = SLUGS[tool.id];
  const copy = EN[tool.id];
  if (!slug || !copy) return [];
  return [{ slug, tool: tool.id, ...copy }];
});

const BY_SLUG = new Map(TOOL_PAGES.map((page) => [page.slug, page]));

export function getToolPage(slug: string): ToolPageContent | undefined {
  return BY_SLUG.get(slug);
}

/** Localised view of a tool page. */
export function localiseToolPage(
  page: ToolPageContent,
  locale: Locale,
): ToolPageContent {
  if (locale === "en") return page;

  const arabic = AR_TITLES[page.tool];
  if (!arabic) {
    // No translation yet: keep the English body rather than machine-mangling
    // it, but localise the privacy answer people most often look for.
    return page;
  }

  return {
    ...page,
    title: arabic.title,
    heading: arabic.heading,
    intro: arabic.intro,
    description: arabic.intro.slice(0, 155),
    faq: [
      { question: "هل تُرفع ملفاتي إلى خادم؟", answer: PRIVACY_ANSWER_AR },
      {
        question: "هل الخدمة مجانية؟",
        answer:
          "نعم، مجانية تمامًا وبدون حساب. لا يوجد خادم لتشغيله، لذا لا توجد تكلفة تُمرَّر إليك.",
      },
    ],
  };
}
