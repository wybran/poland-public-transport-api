import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { describeRoute } from "hono-openapi";
import { CACHE, edgeCache } from "../../../lib/cache";
import type { AppEnv } from "../../../lib/env";
import { errorResponse, NotFoundError } from "../../../lib/errors";
import { errorResponses, jsonBody, jsonResponse, slugParam } from "../../../lib/openapi";
import { activePlaces, recordStats, sharedPlace } from "../places-store";
import { IMAGE_KEY, SHARE_KEY, zPlacesResponse, zSharedPlace, zStatsInput } from "../schema/places";

/** Events, places and ads managed in the panel (src/admin). */
export const places = new Hono<AppEnv>()
	.get(
		"/",
		edgeCache(CACHE.ALERTS),
		describeRoute({
			operationId: "getZgPlaces",
			description: "Events, places and ads to show in the app today, on the map and/or as a notice.",
			responses: { 200: jsonResponse(zPlacesResponse, "Places") },
		}),
		async (c) => c.json({ places: await activePlaces(c.env.DB) }),
	)
	.get(
		"/shared/:key",
		describeRoute({
			operationId: "getZgSharedPlace",
			description: "The place behind a link from the panel or a notification, also before it is published (`active`).",
			responses: {
				200: jsonResponse(zSharedPlace, "Place"),
				400: errorResponses[400],
				404: errorResponses[404],
			},
		}),
		slugParam("key", SHARE_KEY),
		async (c) => {
			// A preview shows the last save at once, and a place switched off must not linger in a cache
			c.header("Cache-Control", "no-store");
			const place = await sharedPlace(c.env.DB, c.req.valid("param").key);
			if (!place) throw new NotFoundError("Unknown place");
			return c.json(place);
		},
	);

export const images = new Hono<AppEnv>().get(
	"/:key",
	describeRoute({
		operationId: "getZgImage",
		description: "An icon (PNG, 192×192) or poster (JPEG) of a place. Never changes, cache it for good.",
		responses: { 200: { description: "Image" }, 400: errorResponses[400], 404: errorResponses[404] },
	}),
	slugParam("key", IMAGE_KEY),
	async (c) => {
		const { key } = c.req.valid("param");
		const image = await c.env.IMAGES_KV.get(key, "stream");
		if (!image) throw new NotFoundError("Unknown image");
		return c.body(image, 200, {
			"Content-Type": key.endsWith(".png") ? "image/png" : "image/jpeg",
			"Cache-Control": "public, max-age=31536000, immutable",
			"X-Content-Type-Options": "nosniff",
		});
	},
);

/**
 * Anonymous daily counters. Keyless like the rest of the API, so anyone can inflate them:
 * good enough for our own overview, not for billing advertisers.
 */
export const stats = new Hono<AppEnv>().post(
	"/",
	describeRoute({
		operationId: "postZgStats",
		description:
			"Counts active devices per day, and views / button taps of places. Needs the `X-App-Name`, `X-App-Version` (e.g. `4.0.9`) and `X-App-Platform` (`ios` / `android`) headers. Nothing about the device or user is stored.",
		responses: { 204: { description: "Counted" }, 400: errorResponses[400] },
	}),
	bodyLimit({ maxSize: 16 * 1024 }),
	jsonBody(zStatsInput),
	async (c) => {
		const platform = c.req.header("X-App-Platform") ?? "";
		const version = c.req.header("X-App-Version") ?? "";
		const invalid = [
			["X-App-Name", c.req.header("X-App-Name") === "przystanek-mzk"],
			["X-App-Platform", platform === "ios" || platform === "android"],
			["X-App-Version", /^\d{1,3}(\.\d{1,4}){1,3}$/.test(version)],
		].find(([, ok]) => !ok);
		if (invalid) {
			const param = String(invalid[0]);
			return errorResponse(c, 400, { error: `Invalid ${param} header`, code: "INVALID_PARAMETER", param });
		}
		await recordStats(c.env.DB, { platform, version }, c.req.valid("json"));
		return c.body(null, 204);
	},
);
