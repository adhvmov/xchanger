import type { Metadata } from "next";

import { HomePage } from "@/components/home-page";
import { absoluteUrl } from "@/lib/i18n/config";

export const metadata: Metadata = {
  title: "OmniConvert — حوّل ملفاتك بخصوصية داخل المتصفح",
  description:
    "محوّل ملفات مجاني يعمل بالكامل داخل متصفحك. حوّل الصور وملفات PDF والمستندات والجداول والصوت والفيديو دون رفع أي شيء.",
  alternates: {
    canonical: absoluteUrl("ar", "/"),
    languages: {
      en: absoluteUrl("en", "/"),
      ar: absoluteUrl("ar", "/"),
      "x-default": absoluteUrl("en", "/"),
    },
  },
};

export default function Page() {
  return <HomePage locale="ar" />;
}
