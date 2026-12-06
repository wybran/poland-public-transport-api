import { decodeEntities } from "../../lib/entities.ts";

// News ("Aktualności") from MZK's website, www.mzk.zgora.pl — plain server-rendered HTML, parsed
// with regexes on its (stable, CMS-made) markup. No HTMLRewriter: `node --test` must run this.
// /aktualnosci/16/                 → list: <div class="article"><a href="/aktualnosci/<slug>-i<id>">…
// /aktualnosci/<slug>-i<id>         → article: <h2 class="page__hdr">, <figure class="ac">, <div class="text">
// The slug is required: `/aktualnosci/i1028` is a 404, an unknown slug redirects to the list.

export const NEWS_BASE_URL = "https://www.mzk.zgora.pl";

/** `mikolaj-w-autobusie-i1028` — the path segment MZK needs to serve an article. */
export const NEWS_SLUG = /^[a-z0-9-]+-i(\d+)$/;

const absolute = (path: string) => new URL(decodeEntities(path), NEWS_BASE_URL).href;
/** MZK shows a placeholder when a news item has no picture — that's no picture for us. */
const imageUrl = (src: string | undefined) =>
	src && !src.includes("/nofoto.") ? absolute(src) : null;
const plain = (html: string) => decodeEntities(html.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();

export type NewsItem = {
	id: number;
	slug: string;
	title: string;
	date: string;
	imageUrl: string | null;
	sourceUrl: string;
};

/** List page → newest-first as MZK shows them (not strictly by id). */
export const parseNewsList = (html: string): { news: NewsItem[] } => {
	const news: NewsItem[] = [];
	for (const [, block = ""] of html.matchAll(/<div class="article">([\s\S]*?)<\/a>/g)) {
		const href = block.match(/<a href="\/aktualnosci\/([^"/]+)"/)?.[1] ?? "";
		const id = href.match(NEWS_SLUG)?.[1];
		const date = block.match(/<time datetime="(\d{4}-\d{2}-\d{2})"/)?.[1];
		const title = block.match(/<h3>([\s\S]*?)<\/h3>/)?.[1];
		if (!id || !date || title === undefined) continue;
		news.push({
			id: Number(id),
			slug: href,
			title: plain(title),
			date,
			imageUrl: imageUrl(block.match(/<img[^>]*\ssrc="([^"]+)"/)?.[1]),
			sourceUrl: `${NEWS_BASE_URL}/aktualnosci/${href}`,
		});
	}
	return { news };
};

/** Article page → null when it isn't one (MZK redirects unknown slugs to the list). */
export const parseNewsArticle = (html: string, slug: string): (NewsItem & { markdown: string }) | null => {
	const id = slug.match(NEWS_SLUG)?.[1];
	const title = html.match(/<h2 class="page__hdr">([\s\S]*?)<\/h2>/)?.[1];
	const start = html.indexOf('<div class="text">');
	if (!id || title === undefined || start < 0) return null;
	// The text block has no nested divs; it's followed by the Facebook widget (or the side panel)
	let end = html.indexOf('<div id="fb-root"', start);
	if (end < 0) end = html.indexOf('<div class="panel"', start);
	const head = html.slice(0, start);
	return {
		id: Number(id),
		slug,
		title: plain(title),
		date: head.match(/<time datetime="(\d{4}-\d{2}-\d{2})"/)?.[1] ?? "",
		imageUrl: imageUrl(head.match(/<figure class="ac">[\s\S]*?<img[^>]*\ssrc="([^"]+)"/)?.[1]),
		sourceUrl: `${NEWS_BASE_URL}/aktualnosci/${slug}`,
		markdown: htmlToMarkdown(html.slice(start + '<div class="text">'.length, end < 0 ? undefined : end)),
	};
};

/**
 * The CMS's rich text → Markdown: paragraphs, headings, lists, bold/italic, links, images, line
 * breaks. Anything else (spans, styles) is dropped to its text.
 * shortcut: tables flatten to text and nested lists lose their indent — fine for MZK's posts so far,
 * a real converter if they start using them.
 */
export const htmlToMarkdown = (html: string) =>
	decodeEntities(
		html
			.replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
			.replace(/\s+/g, " ")
			.replace(/<img[^>]*?\ssrc="([^"]+)"[^>]*>/gi, (tag, src: string) =>
				`![${tag.match(/\salt="([^"]*)"/)?.[1] ?? ""}](${absolute(src)})`,
			)
			.replace(/<a[^>]*?\shref="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, text: string) =>
				href.startsWith("javascript:") ? text : `[${text.trim()}](${absolute(href)})`,
			)
			.replace(/<h[1-6][^>]*>/gi, "\n\n### ")
			.replace(/<li[^>]*>/gi, "\n- ")
			.replace(/<br\s*\/?>/gi, "\n")
			// CMS bolds trailing spaces ("<strong>10 </strong>"); "**10 **" wouldn't render as bold
			.replace(/<(strong|b)(?:\s[^>]*)?>(\s*)([\s\S]*?)(\s*)<\/\1>/gi, (_, _t, lead: string, inner: string, trail: string) =>
				inner ? `${lead}**${inner}**${trail}` : lead + trail,
			)
			.replace(/<\/?(em|i)(\s[^>]*)?>/gi, "_")
			.replace(/<\/(p|div|h[1-6]|ul|ol|table|tr)>/gi, "\n\n")
			.replace(/<[^>]*>/g, ""),
	)
		.replace(/\u00a0/g, " ")
		.replace(/ *\n */g, "\n")
		.replace(/ {2,}/g, " ")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
