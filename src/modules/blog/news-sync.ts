import { blogService } from './blog.service.js';

const FEED_URL = 'https://realty.economictimes.indiatimes.com/rss/recentstories';
const MAX_ITEMS = 5;
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

interface NewsItem {
  title: string;
  excerpt: string;
  body: string;
  coverImageUrl: string | null;
  sourceUrl: string;
  publishedAt: Date;
}

function decodeXml(value: string): string {
  const text = value
    .replace(/^<!\[CDATA\[/, '')
    .replace(/\]\]>$/, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)));
  return text.replace(/\s+/g, ' ').trim();
}

function tagValue(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
  return match ? decodeXml(match[1]) : '';
}

function clip(value: string, max: number): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1).trimEnd()}…`;
}

/** RSS media:content is a 100×100 thumb. The sharp file is /photo/{id}.cms. */
function sharpCover(block: string, sourceUrl: string): string | null {
  const id =
    block.match(/<media:content\b[^>]*\burl="[^"]*\/(\d+)\.cms"/i)?.[1] ??
    sourceUrl.match(/\/(\d+)\/?$/)?.[1];
  return id ? `https://etimg.etb2bimg.com/photo/${id}.cms` : null;
}

function parseFeed(xml: string): NewsItem[] {
  const blocks = xml.match(/<item\b[^>]*>[\s\S]*?<\/item>/gi) ?? [];
  const items: NewsItem[] = [];

  for (const block of blocks) {
    const title = clip(tagValue(block, 'title'), 180);
    const sourceUrl = tagValue(block, 'link');
    const summary = tagValue(block, 'description');
    if (title.length < 3 || !sourceUrl.startsWith('https://')) continue;

    const excerpt = clip(summary || title, 400);
    const body = [summary || title, 'Summary from ET Realty. The full story stays on their site.'].join('\n\n');
    const image = sharpCover(block, sourceUrl);
    const published = new Date(tagValue(block, 'pubDate'));

    items.push({
      title,
      excerpt: excerpt.length >= 10 ? excerpt : clip(title, 400),
      body: body.length >= 20 ? body : `${title}\n\n${body}`,
      coverImageUrl: image && image.startsWith('https://') ? image.slice(0, 500) : null,
      sourceUrl: sourceUrl.slice(0, 500),
      publishedAt: Number.isNaN(published.getTime()) ? new Date() : published,
    });
    if (items.length >= MAX_ITEMS) break;
  }

  return items;
}

export async function syncRealtyNews(): Promise<{ saved: number; skipped: number }> {
  const response = await fetch(FEED_URL, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) {
    throw new Error(`ET Realty feed returned ${response.status}`);
  }
  const items = parseFeed(await response.text());
  let saved = 0;
  let skipped = 0;
  for (const item of items) {
    const result = await blogService.saveNewsItem(item);
    if (result === 'saved') saved += 1;
    else skipped += 1;
  }
  return { saved, skipped };
}

function msUntilNextIst(hour: number, minute: number): number {
  const istNow = new Date(Date.now() + IST_OFFSET_MS);
  const next = new Date(istNow);
  next.setUTCHours(hour, minute, 0, 0);
  if (next.getTime() <= istNow.getTime()) next.setUTCDate(next.getUTCDate() + 1);
  return next.getTime() - istNow.getTime();
}

let running = false;

async function runSafely(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const result = await syncRealtyNews();
    console.log(`[news-sync] saved ${result.saved}, already stored ${result.skipped}`);
  } catch (error) {
    console.error('[news-sync] failed', error);
  } finally {
    running = false;
  }
}

/** Pulls latest ET Realty stories on startup, then every day at 7:00 IST. */
export function startNewsScheduler(): void {
  void runSafely();
  const arm = () => {
    const wait = msUntilNextIst(7, 0);
    console.log(`[news-sync] next run in ${Math.round(wait / 60000)} minutes`);
    setTimeout(() => {
      void runSafely().finally(arm);
    }, wait);
  };
  arm();
}
