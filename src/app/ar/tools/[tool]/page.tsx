import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ToolPage } from "@/components/tool-page";
import { absoluteUrl } from "@/lib/i18n/config";
import {
  TOOL_PAGES,
  getToolPage,
  localiseToolPage,
} from "@/lib/seo/tool-pages";
import {
  faqPageLd,
  jsonLdScript,
  softwareApplicationLd,
} from "@/lib/seo/structured-data";

/** The Arabic mirror of /tools/[tool]. */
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
  const base = getToolPage(slug);
  if (!base) return {};

  const page = localiseToolPage(base, "ar");
  const path = `/tools/${page.slug}/`;

  return {
    title: page.title,
    description: page.description,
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
      title: page.title,
      description: page.description,
      url: absoluteUrl("ar", path),
      locale: "ar",
    },
  };
}

export default async function Page({ params }: { params: Params }) {
  const { tool: slug } = await params;
  const base = getToolPage(slug);
  if (!base) notFound();

  const page = localiseToolPage(base, "ar");
  const related = TOOL_PAGES.filter((item) => item.slug !== page.slug)
    .slice(0, 6)
    .map((item) => ({
      slug: item.slug,
      label: localiseToolPage(item, "ar").heading,
    }));

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLdScript([
          softwareApplicationLd("ar"),
          faqPageLd(page),
        ])}
      />
      <ToolPage locale="ar" content={page} related={related} />
    </>
  );
}
