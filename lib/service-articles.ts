import library from './service-articles.json';

export type ServiceArticle = typeof library.articles[number];
export const serviceArticles = library.articles;
export const getServiceArticle = (slug: string) => serviceArticles.find(article => article.slug === slug);

export const serviceArticleSummaries = serviceArticles.map(article => ({
  slug: article.slug,
  subject: article.title,
  intro: article.description,
  keywords: article.tags,
  tier: 'service-guide',
  published_at: article.date + 'T00:00:00.000Z',
  created_at: article.date + 'T00:00:00.000Z',
  image: article.image,
}));
