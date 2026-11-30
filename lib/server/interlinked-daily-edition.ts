import { createHash } from "node:crypto";
import type { Pool } from "pg";
import type { SupabaseClient } from "@supabase/supabase-js";
import { parse, type HTMLElement } from "node-html-parser";
import { newsletterSourceLinks } from "../newsletter-source-links";
import { editorialUsefulness, writeEdition, type EditorRequest, type SourcePacket } from "./interlinked-editorial";
import { interlinkedDatabase } from "./interlinked-audience";

type Feed = { name: string; url: string; hosts: readonly string[] };
type Story = { publisher: string; title: string; description: string; url: string; published: Date; hosts: readonly string[] };

const feeds: readonly Feed[] = [
  { name: "OpenAI", url: "https://openai.com/news/rss.xml", hosts: ["openai.com"] },
  { name: "Google AI", url: "https://blog.google/innovation-and-ai/technology/ai/rss/", hosts: ["blog.google"] },
  { name: "Google DeepMind", url: "https://deepmind.google/blog/rss.xml", hosts: ["deepmind.google"] },
  { name: "Hugging Face", url: "https://huggingface.co/blog/feed.xml", hosts: ["huggingface.co"] },
  { name: "Google Research", url: "https://research.google/blog/rss/", hosts: ["research.google"] },
];

const field = (xml: string, tag: string) => xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\/${tag}>`, "i"))?.[1] || "";

function cleanFeedText(value: string) {
  const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  const decoded = value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (entity, raw: string) => {
      const key = raw.toLowerCase();
      if (!key.startsWith("#")) return entities[key] || entity;
      const point = key.startsWith("#x") ? Number.parseInt(key.slice(2), 16) : Number(key.slice(1));
      return point > 31 && point <= 0x10ffff ? String.fromCodePoint(point) : " ";
    });
  return decoded.replace(/<[^>]*>/g, " ").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
}

function allowedUrl(value: string, hosts: readonly string[]) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && !url.port && hosts.includes(url.hostname)) {
      return url;
    }
  } catch { /* A malformed feed entry is discarded. */ }
  return null;
}

const editorialHosts = feeds.flatMap(feed => feed.hosts);

export function isEditorialSourceUrl(value: string) {
  return Boolean(allowedUrl(value, editorialHosts));
}

export function parseInterlinkedFeed(xml: string, feed: Feed, now: Date): Story[] {
  return Array.from(xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)).slice(0, 20).flatMap(([, item]) => {
    const title = cleanFeedText(field(item, "title"));
    const link = allowedUrl(cleanFeedText(field(item, "link")), feed.hosts);
    const published = new Date(cleanFeedText(field(item, "pubDate")));
    const age = now.getTime() - published.getTime();
    if (!title || title.length > 250 || !link || !Number.isFinite(age) || age < 0 || age > 14 * 86400000) return [];
    link.hash = "";
    return [{
      publisher: feed.name, title, url: link.toString(), published, hosts: feed.hosts,
      description: cleanFeedText(field(item, "description")).slice(0, 450),
    }];
  });
}

async function sourceRequest(url: string, hosts: readonly string[]) {
  const signal = AbortSignal.timeout(6500);
  for (let redirects = 0; redirects < 3; redirects++) {
    const target = allowedUrl(url, hosts);
    if (!target) throw new Error("Source left the approved host");
    const response = await fetch(target, {
      redirect: "manual", signal, cache: "no-store",
      headers: { "User-Agent": "InterlinkedEditorial/1.0" },
    });
    if (response.ok) return { response, url: target.toString() };
    await response.body?.cancel();
    const location = response.headers.get("location");
    if (response.status < 300 || response.status > 399 || !location) break;
    url = new URL(location, target).toString();
  }
  throw new Error("Official source was unavailable");
}

async function boundedText(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Official source returned no body");
  const decoder = new TextDecoder();
  let result = "";
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return result + decoder.decode();
      bytes += value.byteLength;
      if (bytes > 2_000_000) throw new Error("Official source exceeded the size limit");
      result += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

const subjectWords = (title: string) => new Set(title.toLowerCase().match(/[a-z0-9]{3,}/g) || []);

function sameTopic(a: string, b: string) {
  const left = subjectWords(a);
  const right = subjectWords(b);
  const overlap = Array.from(left).filter(word => right.has(word)).length;
  return overlap >= 3 && overlap / Math.max(left.size, right.size) >= 0.7;
}

function sourceKey(value: string) {
  const url = new URL(value);
  url.hash = "";
  for (const key of Array.from(url.searchParams.keys())) if (key.startsWith("utm_")) url.searchParams.delete(key);
  return url.toString().replace(/\/$/, "");
}

function citationUrls(insights: unknown) {
  if (!Array.isArray(insights)) return [];
  return insights.flatMap(entry => typeof entry === "string" ? newsletterSourceLinks(entry) : [])
    .flatMap(part => part.href && isEditorialSourceUrl(part.href) ? [part.href] : []);
}

async function gatherCandidates(now: Date, used: ReadonlySet<string>, recentTitles: readonly string[], peerSource?: string) {
  const results = await Promise.allSettled(feeds.map(async feed => {
    const { response } = await sourceRequest(feed.url, feed.hosts);
    return parseInterlinkedFeed(await boundedText(response), feed, now);
  }));
  if (results.every(result => result.status === "rejected")) throw new Error("All Interlinked editorial feeds were unavailable");

  const ranked = results.flatMap(result => result.status === "fulfilled" ? result.value : [])
    .flatMap(story => {
      const usefulness = editorialUsefulness(story);
      const ageInDays = (now.getTime() - story.published.getTime()) / 86400000;
      return usefulness > 0 ? [{ story, priority: usefulness * 3 - ageInDays }] : [];
    })
    .sort((a, b) => b.priority - a.priority);

  const counts = new Map<string, number>();
  const titles = [...recentTitles];
  return ranked.flatMap(({ story }) => {
    if (peerSource ? sourceKey(story.url) !== sourceKey(peerSource) : used.has(sourceKey(story.url))) return [];
    const count = counts.get(story.publisher) || 0;
    if (count >= 3 || titles.some(title => title === story.title || sameTopic(title, story.title))) return [];
    counts.set(story.publisher, count + 1);
    titles.push(story.title);
    return [story];
  });
}

function byline(document: HTMLElement, title: string, pageUrl: URL) {
  const validName = (name: unknown): name is string => typeof name === "string" && name.trim().length >= 2 &&
    name.length <= 80 && !/[<>\[\]{}\r\n]|https?:/i.test(name);
  const authors = new Set<string>();
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const data = JSON.parse(script.rawText);
      const records = Array.isArray(data) ? data : data?.["@graph"] || [data];
      for (const record of records) {
        if (!/^(?:Article|NewsArticle|BlogPosting|SocialMediaPosting|TechArticle|Report)$/.test(record?.["@type"])) continue;
        if (record.url !== pageUrl.href && record["@id"] !== pageUrl.href && record.headline !== title) continue;
        const names = Array.isArray(record.author) ? record.author : [record.author];
        for (const author of names) {
          const name = typeof author === "string" ? author : author?.name;
          if (validName(name)) authors.add(name.trim());
        }
      }
    } catch { /* Unsupported or unrelated structured data does not establish authorship. */ }
  }
  if (!authors.size) {
    const name = document.querySelector('meta[name="author"]')?.getAttribute("content");
    if (validName(name)) authors.add(name.trim());
  }
  // A Hugging Face community post has an account namespace; require a matching profile in the article's own byline.
  const account = pageUrl.hostname === "huggingface.co" && /^\/blog\/([a-zA-Z0-9_-]+)\/[^/]+\/?$/.exec(pageUrl.pathname)?.[1];
  const blog = account && document.querySelector(".blog-content");
  const heading = blog && blog.querySelector("h1");
  const firstParagraph = blog && blog.querySelector("p");
  const profile = account && blog && heading && firstParagraph && blog.querySelectorAll(`a[href="/${account}"][title]`)
    .find(link => link.range[0] >= heading.range[1] && link.range[0] < firstParagraph.range[0]);
  const name = profile && profile.getAttribute("title");
  return { authors: Array.from(authors).slice(0, 12), contributor: validName(name) ? name.trim() : undefined };
}

function representativePassages(paragraphs: string[]) {
  // Sample across the full article. Within each interval prefer methods and qualifications to transitional prose.
  const describesMethod = /\b(?:limitation|caveat|baseline|held.out|synthetic|methodology|sample size|evaluated|restricted to)\b/i;
  for (let count = Math.min(28, paragraphs.length); count >= 2; count--) {
    const selected = Array.from({ length: count }, (_, index) => {
      const interval = paragraphs.slice(Math.floor(index * paragraphs.length / count), Math.floor((index + 1) * paragraphs.length / count));
      return index === 0 ? interval[0] : interval.find(value => describesMethod.test(value)) || interval[interval.length - 1];
    });
    const characters = selected.reduce((sum, value) => sum + value.length, 0);
    if (characters <= 12_000) return characters >= 250 ? selected : [];
  }
  return [];
}

export function articleDetails(html: string, expectedTitle: string, url: string) {
  const document = parse(html);
  const credit = byline(document, expectedTitle, new URL(url));
  const headings = [
    document.querySelector('meta[property="og:title"]')?.getAttribute("content"),
    document.querySelector("h1")?.text,
    document.querySelector("title")?.text,
  ];
  if (!headings.some(heading => heading && (heading.trim().toLowerCase() === expectedTitle.trim().toLowerCase() ||
    sameTopic(heading, expectedTitle)))) return { ...credit, evidence: [] };
  for (const element of document.querySelectorAll("nav, aside, footer, form, script, style, noscript, [hidden], [aria-hidden=true], [role=navigation]")) {
    element.remove();
  }
  const body = document.querySelector("[itemprop=articleBody], .blog-content") || document.querySelector("article") || document.querySelector("main, [role=main]");
  const evidence = new Set<string>();
  for (const paragraph of body?.querySelectorAll("p, li") || []) {
    const text = paragraph.text.replace(/\s+/g, " ").trim();
    if (text.length < 60 || text.length > 1800 || paragraph.querySelector("p, li")) continue;
    if (/\b(?:accept cookies|cookie preferences|subscribe to our newsletter|sign up for our newsletter|all rights reserved)\b/i.test(text)) continue;
    const linkLength = paragraph.querySelectorAll("a").reduce((sum, link) => sum + link.text.length, 0);
    if (linkLength <= text.length / 2) evidence.add(text);
  }
  return { ...credit, evidence: representativePassages(Array.from(evidence)) };
}

async function readArticle(story: Story): Promise<SourcePacket | null> {
  const { response, url } = await sourceRequest(story.url, story.hosts);
  if (!/^(?:text\/html|application\/xhtml\+xml)\b/i.test(response.headers.get("content-type") || "")) {
    await response.body?.cancel();
    return null;
  }
  const details = articleDetails(await boundedText(response), story.title, url);
  return details.evidence.length ? { ...story, url, ...details } : null;
}

function previousParagraphs(row: { intro?: unknown; power_move?: unknown }) {
  return [row.intro, row.power_move].flatMap(value => typeof value === "string"
    ? [newsletterSourceLinks(value).filter(part => !part.href).map(part => part.text).join("").trim()]
    : []).filter(Boolean);
}

async function recentEditorialSignals(supabase: SupabaseClient, now: Date, today: string) {
  const { data, error } = await supabase.from("newsletter_posts").select("slug,subject,insights,intro,power_move")
    .or("slug.like.interlinked-free-%,slug.like.interlinked-premium-%").eq("status", "published")
    .gte("published_at", new Date(now.getTime() - 14 * 86400000).toISOString())
    .order("published_at", { ascending: false }).limit(40).abortSignal(AbortSignal.timeout(6500));
  if (error) throw new Error("Recent Interlinked source history unavailable");
  const previous = (data || []).filter(row => !row.slug.endsWith(today));
  return {
    links: new Set(previous.flatMap(row => citationUrls(row.insights)).map(sourceKey)),
    titles: previous.map(row => String(row.subject || "")),
    paragraphs: previous.flatMap(previousParagraphs),
  };
}

async function prepareEdition(candidates: readonly Story[], used: ReadonlySet<string>, recentTitles: readonly string[], latestAttempt: number, pastParagraphs: readonly string[], writer?: EditorRequest) {
  let attempts = 0;
  for (let offset = 0; offset < candidates.length && attempts < 3 && Date.now() < latestAttempt; offset += 3) {
    const articles = await Promise.allSettled(candidates.slice(offset, offset + 3).map(readArticle));
    for (const result of articles) {
      if (result.status !== "fulfilled" || !result.value || used.has(sourceKey(result.value.url))) continue;
      const article = result.value;
      // Reserve enough time for verification and database readback before starting another candidate.
      if (Date.now() >= latestAttempt) throw new Error("Interlinked editorial verification needs a fresh cron attempt");
      attempts++;
      const copy = await writeEdition(article, recentTitles, writer, pastParagraphs);
      if (copy) return { article, copy };
      if (attempts === 3) break;
    }
  }
  throw new Error(attempts ? "Interlinked could not produce a supported edition from the available articles" :
    "No fresh, unused Interlinked article with a readable body qualified for publication");
}

const publishedMarker = "ais-editorial/v2";
const readyPrefix = publishedMarker + "/ready/";
const copyColumns = [
  "slug", "tier", "subject", "intro", "insights", "power_move", "closing", "exclusive_insight", "ai_recommendation",
  "keywords", "quote", "offer", "day_type", "business_id",
] as const;
const issueColumns = [...copyColumns, "status", "published_at", "send_feedback"].join(",");

type StoredRow = Record<string, unknown> & { slug: string; subject: string; status: string; published_at: string | null };

function pairMarker(rows: readonly StoredRow[]) {
  const ordered = [...rows].sort((a, b) => a.slug.localeCompare(b.slug));
  const copy = ordered.map(row => copyColumns.map(key => row[key] ?? null));
  return readyPrefix + createHash("sha256").update(JSON.stringify(copy)).digest("hex");
}

function issueSlugs(day: string) {
  return [`interlinked-free-${day}`, `interlinked-premium-${day}`];
}

function publishedPair(rows: readonly StoredRow[]) {
  return rows.length === 2 && rows.every(row => row.status === "published" && row.published_at);
}

function requireReadyPair(rows: readonly StoredRow[], day: string) {
  const marker = pairMarker(rows);
  const complete = ["free", "premium"].every(tier => rows.some(row =>
    row.slug === `interlinked-${tier}-${day}` && row.tier === tier &&
    row.status === "draft" && row.published_at === null && row.send_feedback === marker));
  if (rows.length !== 2 || !complete) throw new Error("An editorial draft is incomplete or changed; the reviewed Interlinked pair cannot be published");
  return marker;
}

async function lookupDay(supabase: SupabaseClient, day: string): Promise<StoredRow[]> {
  const { data, error } = await supabase.from("newsletter_posts")
    .select(issueColumns).in("slug", issueSlugs(day)).abortSignal(AbortSignal.timeout(6500));
  if (error) throw new Error("Today's Interlinked issue lookup failed");
  return (data || []) as unknown as StoredRow[];
}

async function editionRows(supabase: SupabaseClient, now: Date, latestAttempt: number, writer?: EditorRequest, peer?: StoredRow) {
  const day = now.toISOString().slice(0, 10);
  const peerSource = peer && citationUrls(peer.insights)[0];
  if (peer && !peerSource) throw new Error("The published half of today's Interlinked issue has no source for its companion");
  const recent = await recentEditorialSignals(supabase, now, day);
  const candidates = await gatherCandidates(now, recent.links, recent.titles, peerSource);
  const previousSubjects = peer ? [peer.subject, ...recent.titles] : recent.titles;
  const pastParagraphs = peer ? [...previousParagraphs({ intro: peer.intro, power_move: peer.power_move }), ...recent.paragraphs] : recent.paragraphs;
  const { article, copy } = await prepareEdition(candidates, recent.links, previousSubjects, latestAttempt, pastParagraphs, writer);
  const author = article.contributor || article.authors?.[0];
  const authorLabel = !article.contributor && (article.authors?.length || 0) > 1 ? author + " and colleagues" : author;
  const credit = authorLabel && authorLabel.toLowerCase() !== article.publisher.toLowerCase() ? `${authorLabel} on ${article.publisher}` : article.publisher;
  const citation = `[${credit} · ${article.published.toISOString().slice(0, 10)}](${article.url})`;

  return (["free", "premium"] as const).map(tier => {
    const issue = copy[tier];
    return {
      ...issue, slug: `interlinked-${tier}-${day}`, tier,
      insights: [`${issue.insights[0]} ${citation}`, ...issue.insights.slice(1)],
      keywords: ["AIS Interlinked", "applied AI", article.publisher],
      send_feedback: publishedMarker,
      status: "published",
      published_at: now.toISOString(),
    };
  });
}

async function insertRows(supabase: SupabaseClient, rows: StoredRow[]) {
  // New pairs are inserted in one statement. Concurrent writers never overwrite a row they did not author.
  const { error } = await supabase.from("newsletter_posts").insert(rows).abortSignal(AbortSignal.timeout(6500));
  if (error && error.code !== "23505") throw new Error("Interlinked edition insert failed");
  return !error;
}

type StageResult = {
  day: string;
  status: "preview" | "staged" | "already-staged" | "published";
  rows: StoredRow[];
};

export async function stageInterlinkedEdition(supabase: SupabaseClient, now: Date, writer: EditorRequest, options: { checkOnly?: boolean } = {}): Promise<StageResult> {
  const day = now.toISOString().slice(0, 10);
  const existing = await lookupDay(supabase, day);
  if (publishedPair(existing)) return { day, status: "published", rows: [] };
  if (existing.length) {
    requireReadyPair(existing, day);
    return { day, status: "already-staged", rows: [] };
  }
  const draft = (await editionRows(supabase, now, Date.now() + 15 * 60_000, writer)).map(row => ({
    ...row, status: "draft", published_at: null,
  }));
  const marker = pairMarker(draft);
  const rows = draft.map(row => ({ ...row, send_feedback: marker }));
  if (options.checkOnly) return { day, status: "preview", rows };
  const inserted = await insertRows(supabase, rows);
  const stored = await lookupDay(supabase, day);
  if (publishedPair(stored)) return { day, status: "published", rows: [] };
  const storedMarker = requireReadyPair(stored, day);
  if (inserted && storedMarker !== marker) throw new Error("Interlinked staged content did not match its readback");
  return { day, status: inserted ? "staged" : "already-staged", rows: [] };
}

export async function promoteInterlinkedDraftPair(now: Date, expectedMarker: string, pool: Pool = interlinkedDatabase()) {
  const day = now.toISOString().slice(0, 10);
  const slugs = issueSlugs(day);
  const client = await pool.connect();
  try {
    await client.query("begin");
    // Both the digest check and publication happen under the two row locks, in a consistent order.
    const { rows } = await client.query<StoredRow>(
      `select ${issueColumns} from public.newsletter_posts where slug = any($1::text[]) order by slug for update`, [slugs]);
    if (publishedPair(rows)) {
      await client.query("commit");
      return false;
    }
    const marker = requireReadyPair(rows, day);
    if (marker !== expectedMarker) throw new Error("The staged Interlinked edition changed during release");
    const update = await client.query(
      `update public.newsletter_posts set status = 'published', published_at = $2, send_feedback = $3
       where slug = any($1::text[]) and status = 'draft' and published_at is null and send_feedback = $4 returning slug`,
      [slugs, now.toISOString(), publishedMarker, marker]);
    if (update.rowCount !== 2) throw new Error("Both Interlinked drafts must be released together");
    await client.query("commit");
    return true;
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function publishInterlinkedEdition(supabase: SupabaseClient, now = new Date()) {
  const latestAttempt = Date.now() + 150_000;
  const day = now.toISOString().slice(0, 10);
  const [freeSlug, premiumSlug] = issueSlugs(day);
  const existing = await lookupDay(supabase, day);
  if (publishedPair(existing)) return { day, freeSlug, premiumSlug, skipped: true };

  let changed: boolean;
  if (existing.some(row => row.status !== "published" || !row.published_at)) {
    const marker = requireReadyPair(existing, day);
    changed = await promoteInterlinkedDraftPair(now, marker);
  } else {
    const peer = existing[0];
    const rows = await editionRows(supabase, now, latestAttempt, undefined, peer);
    changed = await insertRows(supabase, rows.filter(row => row.slug !== peer?.slug));
  }
  if (!publishedPair(await lookupDay(supabase, day))) throw new Error("The published Interlinked issue pair could not be confirmed");
  return { day, freeSlug, premiumSlug, skipped: !changed };
}
