import type { Metadata } from "next";

import { FormatsPage } from "@/components/formats-page";
import { absoluteUrl } from "@/lib/i18n/config";

export const metadata: Metadata = {
  title: "Supported formats",
  description:
    "Every image, document, spreadsheet, data, audio, video and archive format OmniConvert can convert — including which ones can only be read, stated plainly.",
  alternates: {
    canonical: absoluteUrl("en", "/formats/"),
    languages: {
      en: absoluteUrl("en", "/formats/"),
      ar: absoluteUrl("ar", "/formats/"),
      "x-default": absoluteUrl("en", "/formats/"),
    },
  },
};

export default function Page() {
  return <FormatsPage locale="en" />;
}
