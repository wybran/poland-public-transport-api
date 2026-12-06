import { z } from "./common";

// www.mzk.zgora.pl news ("Aktualności"); parsed in ../news-parse.ts.

export const zNewsItem = z.object({
	id: z.number().meta({ description: "MZK's id of the news item (the number in its URL)" }),
	slug: z.string().meta({
		description: "Path segment for /v1/zg/news/{slug} (MZK's URL needs it, the id alone isn't enough)",
		example: "mikolaj-w-autobusie-i1028",
	}),
	title: z.string(),
	date: z.string().meta({ description: "Publication date, YYYY-MM-DD", example: "2026-12-02" }),
	imageUrl: z.string().nullable().meta({ description: "Picture on www.mzk.zgora.pl; null when there is none" }),
	sourceUrl: z.string().meta({ description: "The news item on www.mzk.zgora.pl — for an \"open in browser\" link" }),
});

export const zNewsListResponse = z.object({ news: z.array(zNewsItem) });

export const zNewsResponse = zNewsItem.extend({
	markdown: z.string().meta({ description: "Article text as Markdown (links and images point to www.mzk.zgora.pl)" }),
});
