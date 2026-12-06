import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { annotate } from "./tracing";

export type CachePolicy = {
	/** Seconds a response is served from cache without asking upstream. */
	ttl: number;
	/** Seconds a response is kept as a fallback for when upstream fails. */
	staleTtl: number;
};

export const CACHE = {
	/** Real-time data: vehicles, departures. Fallback for 5 min if MZK is down. */
	REALTIME: { ttl: 10, staleTtl: 5 * 60 },
	/** Rarely changing data: stops, tracks. Fallback for a day. */
	STATIC: { ttl: 60 * 60, staleTtl: 24 * 60 * 60 },
	/** Announcements: refresh every minute, fall back for an hour. */
	ALERTS: { ttl: 60, staleTtl: 60 * 60 },
	/** News from MZK's website: a few posts a month. Fall back for a day. */
	NEWS: { ttl: 15 * 60, staleTtl: 24 * 60 * 60 },
	/** Timetable data that depends on "today" — short ttl so it rolls over soon after midnight. */
	DAILY: { ttl: 5 * 60, staleTtl: 24 * 60 * 60 },
} as const satisfies Record<string, CachePolicy>;

/** How long clients may cache errors and stale fallbacks. */
const ERROR_MAX_AGE = 10;

const CACHED_AT_HEADER = "X-Cached-At";

/** Response headers exposed to clients. */
export const CACHE_STATUS_HEADER = "X-Cache"; // HIT | MISS | STALE | BYPASS
export const DATA_AGE_HEADER = "X-Data-Age"; // seconds since data was fetched from upstream

/** `caches.default` is missing outside Workers (e.g. unit tests). */
const getCache = (): Cache | undefined =>
	typeof caches === "undefined" ? undefined : caches.default;

const waitUntil = (c: Context, promise: Promise<unknown>) => {
	try {
		c.executionCtx.waitUntil(promise);
	} catch {
		// No ExecutionContext (tests) — let it run unattended
	}
};

const ageOf = (res: Response) =>
	Math.max(
		0,
		Math.floor(
			(Date.now() - Number(res.headers.get(CACHED_AT_HEADER) ?? 0)) / 1000,
		),
	);

/**
 * Cache-Control for clients and Cloudflare's Workers Caching in front of us.
 * `stale-if-error` bounds how long Workers Caching may serve an old copy when
 * the Worker fails — without it, it would serve stale data indefinitely.
 */
const cacheControlHeader = (maxAge: number, staleIfError?: number) =>
	staleIfError
		? `max-age=${maxAge}, stale-if-error=${staleIfError}`
		: `max-age=${maxAge}`;

/** Copy of a cached response with client-facing headers. */
const serveCached = (
	cached: Response,
	status: "HIT" | "STALE",
	cacheControl: string,
) => {
	const res = new Response(cached.body, cached);
	res.headers.delete(CACHED_AT_HEADER);
	res.headers.set(CACHE_STATUS_HEADER, status);
	res.headers.set(DATA_AGE_HEADER, String(ageOf(cached)));
	res.headers.set("Cache-Control", cacheControl);
	return res;
};

/**
 * Caches the route's JSON response in Cloudflare's edge cache (per data center).
 *
 * - fresh (< ttl)          → served from cache, handler and upstream are skipped
 * - expired / missing      → handler runs, a 200 response is stored for `staleTtl`
 * - handler fails with 5xx → last good response is served (X-Cache: STALE)
 *
 * We cache our own response rather than the upstream one, because MZK sends
 * `no-store` and `Set-Cookie`, which keep Cloudflare from caching it.
 */
export const edgeCache = (policy: CachePolicy) =>
	createMiddleware(async (c, next) => {
		const cache = getCache();
		if (!cache || c.req.method !== "GET") {
			await next();
			c.header(CACHE_STATUS_HEADER, "BYPASS");
			return;
		}

		const key = new Request(c.req.url, { method: "GET" });
		const cached = await cache.match(key);

		if (cached) {
			const age = ageOf(cached);
			if (age < policy.ttl) {
				annotate({ "cache.status": "HIT", "cache.age_s": age });
				return serveCached(
					cached,
					"HIT",
					cacheControlHeader(policy.ttl - age, policy.staleTtl),
				);
			}
		}

		await next();

		if (c.res.status === 200) {
			const toStore = new Response(c.res.clone().body, c.res);
			toStore.headers.set(CACHED_AT_HEADER, String(Date.now()));
			// Controls how long Cloudflare keeps it, not what clients see
			toStore.headers.set("Cache-Control", `public, max-age=${policy.staleTtl}`);
			waitUntil(c, cache.put(key, toStore));

			annotate({ "cache.status": "MISS" });
			c.header(CACHE_STATUS_HEADER, "MISS");
			c.header(DATA_AGE_HEADER, "0");
			c.header("Cache-Control", cacheControlHeader(policy.ttl, policy.staleTtl));
			return;
		}

		// 5xx, or 203 = degraded fallback (e.g. stops built from GTFS): a cached
		// copy of the real response is better
		if ((c.res.status >= 500 || c.res.status === 203) && cached) {
			annotate({ "cache.status": "STALE" });
			c.res = serveCached(cached, "STALE", cacheControlHeader(ERROR_MAX_AGE));
			return;
		}

		// 4xx, or 5xx with nothing to fall back to
		c.header("Cache-Control", cacheControlHeader(ERROR_MAX_AGE));
	});
