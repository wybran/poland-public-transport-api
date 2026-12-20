import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { describeRoute } from "hono-openapi";
import type { AppEnv } from "../lib/env";
import { errorResponse, NotFoundError } from "../lib/errors";
import { idParam, jsonBody, query } from "../lib/openapi";
import { z } from "../lib/zod";
import { allPlaces, createPlace, deletePlace, readStats, updatePlace } from "../providers/zielona-gora/places-store";
import { zPlaceInput } from "../providers/zielona-gora/schema/places";
import { requireAccess } from "./access";
import { imageKey } from "./image-key";
import panel from "./panel.html";

const hidden = describeRoute({ hide: true });

/** Panel for events, places, ads and statistics. Mounted at /admin, behind Cloudflare Access. */
export const admin = new Hono<AppEnv>()
	.use(requireAccess)

	.get("/", hidden, (c) => {
		const nonce = crypto.randomUUID();
		c.header(
			"Content-Security-Policy",
			[
				"default-src 'none'",
				`script-src 'nonce-${nonce}'`,
				"style-src 'unsafe-inline' https://cdn.jsdelivr.net",
				"img-src 'self' data: blob: https://tiles.openfreemap.org",
				"connect-src 'self' https://tiles.openfreemap.org",
				"worker-src blob:",
				"form-action 'none'",
				"base-uri 'none'",
				"frame-ancestors 'none'",
			].join("; "),
		);
		return c.html(panel.replaceAll("__NONCE__", nonce));
	})

	.get("/api/places", hidden, async (c) => c.json({ places: await allPlaces(c.env.DB) }))
	.post("/api/places", hidden, jsonBody(zPlaceInput), async (c) =>
		c.json({ id: await createPlace(c.env.DB, c.req.valid("json")) }, 201),
	)
	.put("/api/places/:id", hidden, idParam("id"), jsonBody(zPlaceInput), async (c) => {
		const { id } = c.req.valid("param");
		if (!(await updatePlace(c.env.DB, id, c.req.valid("json")))) throw new NotFoundError("Unknown place");
		return c.json({ id });
	})
	.delete("/api/places/:id", hidden, idParam("id"), async (c) => {
		if (!(await deletePlace(c.env.DB, c.req.valid("param").id))) throw new NotFoundError("Unknown place");
		return c.body(null, 204);
	})

	.get("/api/stats", hidden, query({ days: z.coerce.number().int().min(1).max(366).default(30) }), async (c) =>
		c.json(await readStats(c.env.DB, c.req.valid("query").days)),
	)

	// shortcut: lists up to 1000 icons and never deletes unused images, add both when KV's free 1 GB gets close
	.get("/api/icons", hidden, async (c) => {
		const { keys } = await c.env.IMAGES_KV.list({ prefix: "icon-" });
		return c.json({ icons: keys.map((key) => key.name) });
	})
	// Not a form content type, so another website can't post here with our cookie (CORS preflight)
	.post("/api/images", hidden, bodyLimit({ maxSize: 2 * 1024 * 1024 }), async (c) => {
		const bytes = new Uint8Array(await c.req.arrayBuffer());
		const key = await imageKey(bytes, c.req.header("Content-Type"));
		if (!key) {
			return errorResponse(c, 400, {
				error: "Expected a PNG icon or a JPEG poster",
				code: "INVALID_PARAMETER",
				param: "image",
			});
		}
		await c.env.IMAGES_KV.put(key, bytes);
		return c.json({ key }, 201);
	});
