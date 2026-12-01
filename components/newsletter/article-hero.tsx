import Link from 'next/link';
import type { ReactNode } from 'react';
import LegacyArticleShare from '@/components/LegacyArticleShare';
import styles from './article.module.css';
import { ArticleHeadline } from './article-headline';

type Props = {
  title: string;
  description: ReactNode;
  date: string;
  tags: string[];
  url: string;
};

export function ArticleHero({ title, description, date, tags, url }: Props) {
  const published = new Date(date).toLocaleDateString('en-US', {
    month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  });
  return (
    <header className={styles.hero}>
      <Link href="/newsletter" className={styles.brand}>Interlinked</Link>
      <ArticleHeadline title={title} />
      <p className={styles.description} data-speakable="intro">{description}</p>
      <div className={styles.meta}>
        <time dateTime={date}>Published {published}</time>
        <LegacyArticleShare title={title} url={url} />
      </div>
      {tags.length > 0 && (
        <ul className={styles.tags} aria-label="Article tags">
          {tags.map(tag => <li key={tag}><Link href={`/newsletter/archive?tag=${encodeURIComponent(tag)}`}>{tag}</Link></li>)}
        </ul>
      )}
    </header>
  );
}
