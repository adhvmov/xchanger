import type { Metadata } from "next";

import { FormatsPage } from "@/components/formats-page";
import { absoluteUrl } from "@/lib/i18n/config";

export const metadata: Metadata = {
  title: "الصيغ المدعومة",
  description:
    "كل صيغ الصور والمستندات والجداول والبيانات والصوت والفيديو والأرشيفات التي يدعمها OmniConvert، مع توضيح ما يمكن قراءته فقط.",
  alternates: {
    canonical: absoluteUrl("ar", "/formats/"),
    languages: {
      en: absoluteUrl("en", "/formats/"),
      ar: absoluteUrl("ar", "/formats/"),
      "x-default": absoluteUrl("en", "/formats/"),
    },
  },
};

export default function Page() {
  return <FormatsPage locale="ar" />;
}
