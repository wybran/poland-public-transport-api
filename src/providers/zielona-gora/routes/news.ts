import { Hono } from "hono";
import { describeRoute } from "hono-openapi";
import { CACHE, edgeCache } from "../../../lib/cache";
import type { AppEnv } from "../../../lib/env";
import { NotFoundError } from "../../../lib/errors";
import { errorResponses, jsonResponse, slugParam } from "../../../lib/openapi";
import { mzkClient } from "../client";
import { NEWS_SLUG, parseNewsArticle } from "../news-parse";
import { newsScraperOff } from "../news-push";
import { zNewsListResponse, zNewsResponse } from "../schema/news";

export const news = new Hono<AppEnv>()
	.use(edgeCache(CACHE.NEWS))

	.get(
		"/",
		describeRoute({
			operationId: "getZgNews",
			description:
				"News from MZK's website (www.mzk.zgora.pl/aktualnosci): the 16 newest posts, as MZK orders them. Pictures are links to MZK's site, not copies.",
			responses: {
				200: jsonResponse(zNewsListResponse, "News"),
				502: errorResponses[502],
			},
		}),
		async (c) => c.json(newsScraperOff(c.env) ? { news: [] } : await mzkClient.getNews()),
	)

	.get(
		"/:slug",
		describeRoute({
			operationId: "getZgNewsItem",
			description:
				"One news post with its text as Markdown, by the `slug` from /v1/zg/news (or a push's `data.path`). `sourceUrl` is the original post.",
			responses: {
				200: jsonResponse(zNewsResponse, "News post"),
				...errorResponses,
			},
		}),
		slugParam("slug", NEWS_SLUG),
		async (c) => {
			const { slug } = c.req.valid("param");
			if (newsScraperOff(c.env)) throw new NotFoundError("Unknown news post");
			const article = parseNewsArticle(await mzkClient.getNewsHtml({ slug }), slug);
			if (!article) throw new NotFoundError("Unknown news post");
			return c.json(article);
		},
	);
