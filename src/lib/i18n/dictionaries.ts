import type { Locale } from "./config";

/**
 * All user-facing copy. Typed against the English shape so a missing Arabic
 * key is a compile error rather than a blank string in production.
 */
export interface Dictionary {
  nav: { home: string; formats: string; privacy: string; theme: string };
  hero: {
    title: string;
    subtitle: string;
    privacyBadge: string;
    dropzone: string;
    dropzoneHint: string;
    browse: string;
    dropActive: string;
  };
  queue: {
    empty: string;
    convertAll: string;
    convertAllTo: string;
    clearAll: string;
    downloadAll: string;
    downloadZip: string;
    convertTo: string;
    tools: string;
    options: string;
    retry: string;
    remove: string;
    cancel: string;
    download: string;
    files: (n: number) => string;
  };
  status: {
    queued: string;
    loadingEngine: string;
    converting: string;
    done: string;
    error: string;
    cancelled: string;
  };
  options: {
    quality: string;
    resize: string;
    width: string;
    height: string;
    keepAspect: string;
    bitrate: string;
    sampleRate: string;
    resolution: string;
    trimStart: string;
    trimEnd: string;
    original: string;
    pageRange: string;
  };
  errors: {
    unsupported: string;
    unknownType: string;
    noTargets: (format: string) => string;
    tooLarge: string;
    engineFailed: string;
    corrupt: string;
    suggestion: (format: string) => string;
  };
  privacy: { title: string; body: string };
  offline: string;
  footer: { tagline: string; builtWith: string };
}

const en: Dictionary = {
  nav: {
    home: "Converter",
    formats: "Formats",
    privacy: "Privacy",
    theme: "Toggle theme",
  },
  hero: {
    title: "Convert anything, privately",
    subtitle:
      "Images, documents, spreadsheets, audio, video and archives — converted right here in your browser.",
    privacyBadge: "Your files never leave your device",
    dropzone: "Drop files here",
    dropzoneHint: "or click to browse — you can also paste from the clipboard",
    browse: "Choose files",
    dropActive: "Release to add your files",
  },
  queue: {
    empty: "No files yet. Drop some in to get started.",
    convertAll: "Convert all",
    convertAllTo: "Convert all to",
    clearAll: "Clear all",
    downloadAll: "Download all",
    downloadZip: "Download all as ZIP",
    convertTo: "Convert to",
    tools: "Tools",
    options: "Options",
    retry: "Retry",
    remove: "Remove",
    cancel: "Cancel",
    download: "Download",
    files: (n) => (n === 1 ? "1 file" : `${n} files`),
  },
  status: {
    queued: "Queued",
    loadingEngine: "Loading engine…",
    converting: "Converting…",
    done: "Done",
    error: "Failed",
    cancelled: "Cancelled",
  },
  options: {
    quality: "Quality",
    resize: "Resize",
    width: "Width",
    height: "Height",
    keepAspect: "Keep aspect ratio",
    bitrate: "Bitrate",
    sampleRate: "Sample rate",
    resolution: "Resolution",
    trimStart: "Trim from",
    trimEnd: "Trim to",
    original: "Original",
    pageRange: "Pages",
  },
  errors: {
    unsupported: "That conversion isn't supported.",
    unknownType:
      "We couldn't identify this file type, so there's nothing to convert it to.",
    noTargets: (format) => `${format} files can't be converted here.`,
    tooLarge: "This file is very large and may be slow to convert.",
    engineFailed: "The converter couldn't process this file.",
    corrupt: "This file appears to be damaged or incomplete.",
    suggestion: (format) => `Try converting to ${format} instead.`,
  },
  privacy: {
    title: "100% private by design",
    body: "OmniConvert has no server to upload to. Every conversion runs inside your browser using WebAssembly, so your files stay on your device — even the app itself works offline once installed.",
  },
  offline: "You're offline — conversions still work.",
  footer: {
    tagline: "Client-side file conversion. No uploads, no accounts, no tracking.",
    builtWith: "Built with WebAssembly",
  },
};

const ar: Dictionary = {
  nav: {
    home: "المحوّل",
    formats: "الصيغ",
    privacy: "الخصوصية",
    theme: "تبديل المظهر",
  },
  hero: {
    title: "حوّل أي ملف، بخصوصية تامة",
    subtitle:
      "الصور والمستندات والجداول والصوت والفيديو والأرشيفات — تُحوَّل داخل متصفحك مباشرة.",
    privacyBadge: "ملفاتك لا تغادر جهازك أبدًا",
    dropzone: "أفلِت الملفات هنا",
    dropzoneHint: "أو اضغط للاختيار — ويمكنك أيضًا اللصق من الحافظة",
    browse: "اختر الملفات",
    dropActive: "أفلِت لإضافة ملفاتك",
  },
  queue: {
    empty: "لا توجد ملفات بعد. أضِف بعضها للبدء.",
    convertAll: "حوّل الكل",
    convertAllTo: "حوّل الكل إلى",
    clearAll: "امسح الكل",
    downloadAll: "تنزيل الكل",
    downloadZip: "تنزيل الكل كملف ZIP",
    convertTo: "حوّل إلى",
    tools: "أدوات",
    options: "خيارات",
    retry: "إعادة المحاولة",
    remove: "إزالة",
    cancel: "إلغاء",
    download: "تنزيل",
    files: (n) => (n === 1 ? "ملف واحد" : `${n} ملفات`),
  },
  status: {
    queued: "في الانتظار",
    loadingEngine: "جارٍ تحميل المحرّك…",
    converting: "جارٍ التحويل…",
    done: "تم",
    error: "فشل",
    cancelled: "أُلغي",
  },
  options: {
    quality: "الجودة",
    resize: "تغيير الحجم",
    width: "العرض",
    height: "الارتفاع",
    keepAspect: "حافظ على التناسب",
    bitrate: "معدل البت",
    sampleRate: "معدل العينات",
    resolution: "الدقة",
    trimStart: "القص من",
    trimEnd: "القص إلى",
    original: "الأصلي",
    pageRange: "الصفحات",
  },
  errors: {
    unsupported: "هذا التحويل غير مدعوم.",
    unknownType: "تعذّر التعرّف على نوع هذا الملف، لذا لا توجد صيغ متاحة لتحويله.",
    noTargets: (format) => `لا يمكن تحويل ملفات ${format} هنا.`,
    tooLarge: "هذا الملف كبير جدًا وقد يستغرق التحويل وقتًا.",
    engineFailed: "تعذّر على المحوّل معالجة هذا الملف.",
    corrupt: "يبدو أن هذا الملف تالف أو غير مكتمل.",
    suggestion: (format) => `جرّب التحويل إلى ${format} بدلاً من ذلك.`,
  },
  privacy: {
    title: "خصوصية كاملة بحكم التصميم",
    body: "لا يملك OmniConvert خادمًا لرفع الملفات إليه. كل تحويل يجري داخل متصفحك عبر WebAssembly، لذا تبقى ملفاتك على جهازك — بل ويعمل التطبيق نفسه دون اتصال بعد تثبيته.",
  },
  offline: "أنت غير متصل — التحويلات ما زالت تعمل.",
  footer: {
    tagline: "تحويل الملفات داخل المتصفح. بلا رفع، بلا حسابات، بلا تتبّع.",
    builtWith: "مبني على WebAssembly",
  },
};

const DICTIONARIES: Record<Locale, Dictionary> = { en, ar };

export function getDictionary(locale: Locale): Dictionary {
  return DICTIONARIES[locale] ?? DICTIONARIES.en;
}
