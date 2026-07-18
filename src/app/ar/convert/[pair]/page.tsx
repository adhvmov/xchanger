import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ConvertPage } from "@/components/convert-page";
import { absoluteUrl } from "@/lib/i18n/config";
import { buildPairContent } from "@/lib/seo/content";
import { CONVERSION_PAIRS, getPairBySlug, relatedPairs } from "@/lib/seo/pairs";
import {
  breadcrumbLd,
  faqPageLd,
  jsonLdScript,
  softwareApplicationLd,
} from "@/lib/seo/structured-data";

/** The Arabic mirror of /convert/[pair]. Same pairs, localised copy. */
export function generateStaticParams() {
  return CONVERSION_PAIRS.map((pair) => ({ pair: pair.slug }));
}

export const dynamicParams = false;

type Params = Promise<{ pair: string }>;

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const { pair: slug } = await params;
  const pair = getPairBySlug(slug);
  if (!pair) return {};

  const content = buildPairContent(pair, "ar");
  const path = `/convert/${pair.slug}/`;

  return {
    title: content.title,
    description: content.description,
    alternates: {
      canonical: absoluteUrl("ar", path),
      languages: {
        en: absoluteUrl("en", path),
        ar: absoluteUrl("ar", path),
        "x-default": absoluteUrl("en", path),
      },
    },
    openGraph: {
      type: "website",
      title: content.title,
      description: content.description,
      url: absoluteUrl("ar", path),
      locale: "ar",
    },
  };
}

export default async function Page({ params }: { params: Params }) {
  const { pair: slug } = await params;
  const pair = getPairBySlug(slug);
  if (!pair) notFound();

  const content = buildPairContent(pair, "ar");
  const related = relatedPairs(pair).map((item) => ({
    pair: item,
    label: `${item.from.toUpperCase()} إلى ${item.to.toUpperCase()}`,
  }));

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLdScript([
          softwareApplicationLd("ar"),
          faqPageLd(content),
          breadcrumbLd("ar", pair, content.heading),
        ])}
      />
      <ConvertPage
        locale="ar"
        pair={pair}
        content={content}
        related={related}
      />
    </>
  );
}
