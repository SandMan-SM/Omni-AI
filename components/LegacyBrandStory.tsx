import type { Metadata } from 'next';
import Link from 'next/link';
import FamilyLegacyHero from '@/components/FamilyLegacyHero';
import { ArticleHero } from '@/components/newsletter/article-hero';
import styles from '@/components/newsletter/article.module.css';
import article from '@/lib/legacy-brand-article.json';
import { getNewsletterFallbackSummaries } from '@/lib/newsletter-fallback';
import { NewsletterIssueCard } from '@/components/newsletter-issue-card';
import { NewsletterHeader } from '@/components/newsletter-premium-gate';
import { Footer } from '@/components/footer';
import './legacy-brand-story.css';

export const LEGACY_BRAND_POST_SLUG = article.slug;
const origin = 'https://omnileadsagi.com';
const url = `${origin}/newsletter/${LEGACY_BRAND_POST_SLUG}`;
const image = `${origin}/images/editorial/legacy-family-tree-v2.webp`;
const imageAlt = 'Conceptual three-dimensional family legacy tree with seven blank glass profile cards integrated into its branches and roots; no real family records or identities are shown.';
const bodyText = article.webParagraphs.join('\n\n');

export function legacyBrandMetadata(): Metadata {
  return {
    title: { absolute: `${article.title} | Interlinked` },
    description: article.description,
    keywords: article.keywords,
    authors: [article.author],
    alternates: { canonical: url, types: { 'application/rss+xml': `${origin}/newsletter/rss.xml` } },
    openGraph: { type: 'article', title: article.title, description: article.description, url, siteName: 'Interlinked', locale: 'en_US', publishedTime: `${article.date}T00:00:00.000Z`, modifiedTime: `${article.date}T00:00:00.000Z`, authors: [article.author.url], tags: article.keywords, images: [{ url: image, width: 1664, height: 936, type: 'image/webp', alt: imageAlt }] },
    twitter: { card: 'summary_large_image', site: '@SitaniMafi', creator: '@SitaniMafi', title: article.title, description: article.description, images: [{ url: image, alt: imageAlt }] },
  };
}
export default function LegacyBrandStory() {
  const related = getNewsletterFallbackSummaries().filter(post => post.slug !== article.slug && /memory|nervous|system|knowledge|thinking/i.test(`${post.subject} ${post.intro}`)).slice(0, 3);
  const structured = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'Article', '@id': `${url}#article`, headline: article.title, description: article.description, articleBody: bodyText, articleSection: 'Legacy Branding', datePublished: `${article.date}T00:00:00.000Z`, dateModified: `${article.date}T00:00:00.000Z`, mainEntityOfPage: { '@type': 'WebPage', '@id': url }, url, inLanguage: 'en-US', isAccessibleForFree: true, wordCount: bodyText.split(/\s+/).length, keywords: article.keywords, author: { '@type': 'Person', name: article.author.name, url: article.author.url }, publisher: { '@type': 'Organization', name: 'Omni AI', url: origin, logo: { '@type': 'ImageObject', url: `${origin}/favicon.png` }, sameAs: ['https://www.linkedin.com/company/omni-ai', 'https://x.com/SitaniMafi'] }, image: { '@type': 'ImageObject', url: image, width: 1664, height: 936, caption: 'AI-generated conceptual editorial artwork with seven blank illustrative profiles; not a documented family genealogy.' }, isBasedOn: { '@type': 'CreativeWork', name: 'AIS Empire — originating essay', url: 'https://aisempire.org/newsletter/what-is-a-legacy-brand' } },
  ] };
  return <><NewsletterHeader /><main id="main" className="legacy-brand-story">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structured).replace(/</g, '\\u003c') }} />
    <article>
      <ArticleHero title={article.title} description={article.description} date={article.date} tags={article.keywords} url={url} />
      <div className={styles.column}>
        <FamilyLegacyHero alt={imageAlt}/>
        <div className={styles.prose}>{article.webParagraphs.map(paragraph => <p key={paragraph}>{paragraph}</p>)}</div>
        <Link className={styles.cta} href="/book-now">Discuss your family archive</Link>
      </div>
    </article>
    <section className="legacy-omni-section legacy-article-related" aria-labelledby="legacy-related-title"><div className="legacy-omni-section-head"><div><p className="legacy-omni-kicker">Family decisions · Related reading</p><h2 id="legacy-related-title">More to consider.</h2></div></div><div className="legacy-omni-story-grid">{related.map(post => <NewsletterIssueCard key={post.slug} post={post} />)}</div></section>
    <div className="legacy-article-archive"><Link className="legacy-omni-button" href="/newsletter/archive">View full archive <span aria-hidden="true">↗</span></Link></div>
  </main><Footer /></>;
}
