import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ToolPage } from "@/components/tool-page";
import { absoluteUrl } from "@/lib/i18n/config";
import { TOOL_PAGES, getToolPage } from "@/lib/seo/tool-pages";
import {
  faqPageLd,
  jsonLdScript,
  softwareApplicationLd,
} from "@/lib/seo/structured-data";

export function generateStaticParams() {
  return TOOL_PAGES.map((page) => ({ tool: page.slug }));
}

export const dynamicParams = false;

type Params = Promise<{ tool: string }>;

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const { tool: slug } = await params;
  const page = getToolPage(slug);
  if (!page) return {};

  const path = `/tools/${page.slug}/`;
  return {
    title: page.title,
    description: page.description,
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
      title: page.title,
      description: page.description,
      url: absoluteUrl("en", path),
    },
    twitter: {
      card: "summary_large_image",
      title: page.title,
      description: page.description,
    },
  };
}

export default async function Page({ params }: { params: Params }) {
  const { tool: slug } = await params;
  const page = getToolPage(slug);
  if (!page) notFound();

  const related = TOOL_PAGES.filter((item) => item.slug !== page.slug)
    .slice(0, 6)
    .map((item) => ({ slug: item.slug, label: item.heading }));

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLdScript([
          softwareApplicationLd("en"),
          faqPageLd(page),
        ])}
      />
      <ToolPage locale="en" content={page} related={related} />
    </>
  );
}
