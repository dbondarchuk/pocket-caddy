import { useMDXComponents as getMDXComponents } from "@/mdx-components";
import { generateStaticParamsFor, importPage } from "nextra/pages";

export const generateStaticParams = generateStaticParamsFor("mdxPath");

export async function generateMetadata(props: {
  params: Promise<{ mdxPath?: string[] }>;
}) {
  const params = await props.params;
  const { metadata } = await importPage(params.mdxPath);
  const path = params.mdxPath?.length ? params.mdxPath.join("/") : "";
  const canonical = path ? `/docs/${path}` : "/docs";

  return {
    ...metadata,
    alternates: {
      ...(metadata as { alternates?: Record<string, unknown> }).alternates,
      canonical,
    },
    robots: {
      index: true,
      follow: true,
    },
  };
}

const Wrapper = getMDXComponents().wrapper;

export default async function Page(props: {
  params: Promise<{ mdxPath?: string[] }>;
}) {
  const params = await props.params;
  const {
    default: MDXContent,
    toc,
    metadata,
    sourceCode,
  } = await importPage(params.mdxPath);

  return (
    <Wrapper toc={toc} metadata={metadata} sourceCode={sourceCode}>
      <MDXContent {...props} params={params} />
    </Wrapper>
  );
}
