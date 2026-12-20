import { Hono } from "hono";
import { admin } from "./admin";
import { registerDocs } from "./lib/docs";
import type { AppEnv } from "./lib/env";
import { errorHandler, errorResponse } from "./lib/errors";
import { cors, REQUEST_HEADERS } from "./lib/http";
import { annotate } from "./lib/tracing";
import { zielonaGora } from "./providers/zielona-gora";
import { GTFS_SOURCE_URL } from "./providers/zielona-gora/gtfs/files";
import { pushNewAlerts } from "./providers/zielona-gora/alert-push";
import { NEWS_CRON, pushNewNews } from "./providers/zielona-gora/news-push";

const app = new Hono<AppEnv>();

app.use(cors());
app.use(async (c, next) => {
	annotate({
		"client.app": c.req.header("X-App-Name"),
		"client.app_version": c.req.header("X-App-Version"),
	});
	await next();
});
app.onError(errorHandler);
app.notFound((c) =>
	errorResponse(c, 404, { error: "Unknown route", code: "ROUTE_NOT_FOUND" }),
);
app.route("/v1/zg", zielonaGora);
app.all("/zg/*", async (c) => {
	const url = new URL(c.req.url);
	url.pathname = `/v1${url.pathname}`;
	const res = await app.fetch(new Request(url, c.req.raw), c.env, c.executionCtx);
	const out = new Response(res.body, res);
	out.headers.set("Deprecation", "true");
	out.headers.set("Link", `<${url.pathname}>; rel="successor-version"`);
	return out;
});

/**
 * Mirror of MZK's GTFS zip for the GitHub Actions build (scripts/gtfs/build.ts):
 * MZK times out for GitHub's non-Polish IPs, Cloudflare gets through.
 * Direct first, then our Polish relay (see src/lib/upstream.ts). Undocumented;
 * ETag/Last-Modified are passed through, so CI's "feed changed?" check works.
 * Needs the `X-Mirror-Token` header = secret `GTFS_MIRROR_TOKEN`; unset secret → 404.
 * Secret `GTFS_FEED_URL`: MZK's private, always-current feed link (keep it out of this public repo);
 * the public website zip (GTFS_SOURCE_URL) is the fallback, it lags behind mid-year changes.
 */
const sameToken = (given: string | undefined, expected: string) => {
	const a = new TextEncoder().encode(given ?? "");
	const b = new TextEncoder().encode(expected);
	return a.byteLength === b.byteLength && crypto.subtle.timingSafeEqual(a, b);
};
app.get("/internal/gtfs.zip", async (c) => {
	const { MZK_PROXY_URL, MZK_PROXY_TOKEN, GTFS_MIRROR_TOKEN, GTFS_FEED_URL } = c.env as {
		MZK_PROXY_URL?: string;
		MZK_PROXY_TOKEN?: string;
		GTFS_MIRROR_TOKEN?: string;
		GTFS_FEED_URL?: string;
	};
	if (!GTFS_MIRROR_TOKEN || !sameToken(c.req.header("X-Mirror-Token"), GTFS_MIRROR_TOKEN)) {
		return c.notFound();
	}
	const routes: [string, Record<string, string>][] = [];
	for (const source of [GTFS_FEED_URL, GTFS_SOURCE_URL]) {
		if (!source) continue;
		routes.push([source, REQUEST_HEADERS]);
		if (MZK_PROXY_URL) {
			routes.push([
				source.replace(/^https?:\/\/[^/]+/, MZK_PROXY_URL),
				{ ...REQUEST_HEADERS, "X-Proxy-Token": MZK_PROXY_TOKEN ?? "" },
			]);
		}
	}
	for (const [url, headers] of routes) {
		const res = await fetch(url, {
			method: c.req.method, // HEAD stays HEAD: CI's version check doesn't pull 2 MB
			headers,
			signal: AbortSignal.timeout(30_000),
		}).catch(() => null);
		if (!res?.ok) continue;
		const out = new Response(res.body, { headers: { "Content-Type": "application/zip" } });
		for (const h of ["ETag", "Last-Modified", "Content-Length"]) {
			const v = res.headers.get(h);
			if (v) out.headers.set(h, v);
		}
		// Workers Caching would serve a cached copy without checking the token
		out.headers.set("Cache-Control", "no-store");
		return out;
	}
	return errorResponse(c, 502, { error: "MZK GTFS feed unreachable", code: "UPSTREAM_ERROR" });
});

app.route("/admin", admin);
app.get("/", (c, next) =>
	new URL(c.req.url).hostname.startsWith("admin.") ? c.redirect("/admin") : next(),
);

registerDocs(app);

export default {
	fetch: app.fetch,
	/** Crons (wrangler.jsonc `triggers`): new MZK announcements every 5 min, news hourly → pushes. */
	async scheduled(controller, env, ctx) {
		ctx.waitUntil(controller.cron === NEWS_CRON ? pushNewNews(env) : pushNewAlerts(env));
	},
} satisfies ExportedHandler<AppEnv["Bindings"]>;
