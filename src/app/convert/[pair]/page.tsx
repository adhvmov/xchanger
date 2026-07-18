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

/**
 * Static export has no fallback rendering, so every page that will ever exist
 * must be enumerated here at build time.
 */
export function generateStaticParams() {
  return CONVERSION_PAIRS.map((pair) => ({ pair: pair.slug }));
}

// Anything not in generateStaticParams is a genuine 404 rather than an
// attempt to render on demand.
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

  const content = buildPairContent(pair, "en");
  const path = `/convert/${pair.slug}/`;

  return {
    title: content.title,
    description: content.description,
    alternates: {
      canonical: absoluteUrl("en", path),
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
      url: absoluteUrl("en", path),
    },
    twitter: {
      card: "summary_large_image",
      title: content.title,
      description: content.description,
    },
  };
}

export default async function Page({ params }: { params: Params }) {
  const { pair: slug } = await params;
  const pair = getPairBySlug(slug);
  if (!pair) notFound();

  const content = buildPairContent(pair, "en");
  const related = relatedPairs(pair).map((item) => ({
    pair: item,
    label: `${item.from.toUpperCase()} to ${item.to.toUpperCase()}`,
  }));

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLdScript([
          softwareApplicationLd("en"),
          faqPageLd(content),
          breadcrumbLd("en", pair, content.heading),
        ])}
      />
      <ConvertPage
        locale="en"
        pair={pair}
        content={content}
        related={related}
      />
    </>
  );
}
