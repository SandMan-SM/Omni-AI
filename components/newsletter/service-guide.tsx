import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { Footer } from '@/components/footer';
import { JsonLd, breadcrumbSchema } from '@/components/json-ld';
import { NewsletterHeader } from '@/components/newsletter-premium-gate';
import type { ServiceArticle } from '@/lib/service-articles';
import { ArticleHero } from './article-hero';
import styles from './article.module.css';

const origin = 'https://omnileadsagi.com';
const guideUrl = (article: ServiceArticle) => `${origin}/newsletter/${article.slug}`;

export function guideMetadata(article: ServiceArticle): Metadata {
  const url = guideUrl(article);
  const image = { url: origin + article.image, alt: article.imageAlt };
  return {
    title: { absolute: `${article.title} | Interlinked` },
    description: article.description, keywords: article.tags,
    alternates: { canonical: url, types: { 'application/rss+xml': origin + '/newsletter/rss.xml' } },
    openGraph: {
      type: 'article', siteName: 'Interlinked', url, title: article.title, description: article.description,
      publishedTime: article.date + 'T00:00:00.000Z', tags: article.tags, images: [image],
    },
    twitter: { card: 'summary_large_image', title: article.title, description: article.description, images: [image] },
  };
}

export function ServiceGuide({ article }: { article: ServiceArticle }) {
  const url = guideUrl(article);
  const sourceNames: Record<string, string> = {
    'www.facebook.com': 'Meta for Business', 'developers.google.com': 'Google Search Central',
    'support.google.com': 'Google Business Profile Help', 'www.loc.gov': 'Library of Congress',
    'omnileadsagi.com': 'Omni AI service information', 'www.nist.gov': 'National Institute of Standards and Technology',
    'www.cisa.gov': 'Cybersecurity and Infrastructure Security Agency',
  };
  return <><NewsletterHeader /><main id="main" className="mx-auto max-w-5xl px-5 pb-12 text-white">
    <JsonLd data={{
      '@context': 'https://schema.org', '@type': 'Article', mainEntityOfPage: url, headline: article.title,
      description: article.description, datePublished: article.date + 'T00:00:00.000Z', image: origin + article.image,
      author: { '@type': 'Organization', name: 'Interlinked', url: origin + '/newsletter' },
      articleBody: article.paragraphs.join('\n\n'), keywords: article.tags, citation: article.sources,
    }} />
    <JsonLd data={breadcrumbSchema([{ name: 'Interlinked', url: origin + '/newsletter' }, { name: article.title, url }])} />
    <article>
      <ArticleHero title={article.title} description={article.description} date={article.date} tags={article.tags} url={url} />
      <div className={styles.column}>
        <Image src={article.image} alt={article.imageAlt} width={1200} height={675} priority
          sizes="(max-width: 780px) 92vw, 736px" className={styles.image} />
        <div className={styles.prose}>{article.paragraphs.map(p => <p key={p}>{p}</p>)}</div>
        <details className="mb-5 text-sm text-stone-300"><summary className="cursor-pointer">References</summary>
          <ul>{article.sources.map(href => <li key={href}><a className="underline" href={href}>{sourceNames[new URL(href).hostname] ?? new URL(href).hostname}</a></li>)}</ul>
        </details>
        <Link href={article.cta.href} className={styles.cta}>{article.cta.label}</Link>
      </div>
    </article>
  </main><Footer /></>;
}
