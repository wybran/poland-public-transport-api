import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { describeRoute } from "hono-openapi";
import type { AppEnv } from "../lib/env";
import { errorResponse, NotFoundError, UpstreamError } from "../lib/errors";
import { fcmSender } from "../lib/fcm";
import { idParam, jsonBody, query, slugParam } from "../lib/openapi";
import { z } from "../lib/zod";
import {
	allPlaces,
	createPlace,
	deletePlace,
	imageInUse,
	isActive,
	markPushed,
	readStats,
	savedPlace,
	updatePlace,
} from "../providers/zielona-gora/places-store";
import { placeMessage } from "../providers/zielona-gora/place-push";
import { IMAGE_KEY, zPlaceInput, zPushInput } from "../providers/zielona-gora/schema/places";
import { requireAccess } from "./access";
import { deleteUnusedPosters } from "./clean-images";
import { imageKey } from "./image-key";
import panel from "./panel.html";

const hidden = describeRoute({ hide: true });

/** After a change to places. In the background: a failure is logged and the next change tries again. */
const cleanUp = (c: Context<AppEnv>) =>
	c.executionCtx.waitUntil(
		deleteUnusedPosters(c.env.IMAGES_KV, (key) => imageInUse(c.env.DB, key)).catch((error) =>
			console.error("admin: unused posters not deleted", String(error)),
		),
	);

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
	.post("/api/places", hidden, jsonBody(zPlaceInput), async (c) => {
		const id = await createPlace(c.env.DB, c.req.valid("json"));
		cleanUp(c);
		return c.json({ id }, 201);
	})
	.put("/api/places/:id", hidden, idParam("id"), jsonBody(zPlaceInput), async (c) => {
		const { id } = c.req.valid("param");
		if (!(await updatePlace(c.env.DB, id, c.req.valid("json")))) throw new NotFoundError("Unknown place");
		cleanUp(c);
		return c.json({ id });
	})
	.delete("/api/places/:id", hidden, idParam("id"), async (c) => {
		if (!(await deletePlace(c.env.DB, c.req.valid("param").id))) throw new NotFoundError("Unknown place");
		cleanUp(c);
		return c.body(null, 204);
	})
	.post("/api/places/:id/push", hidden, idParam("id"), jsonBody(zPushInput), async (c) => {
		const place = await savedPlace(c.env.DB, c.req.valid("param").id);
		if (!place) throw new NotFoundError("Unknown place");
		// Everyone would open a preview
		if (!isActive(place)) {
			return errorResponse(c, 400, { error: "Place not visible", code: "INVALID_PARAMETER", param: "pushHidden" });
		}
		if (!c.env.FIREBASE_SERVICE_ACCOUNT) throw new UpstreamError("FIREBASE_SERVICE_ACCOUNT missing");
		const message = placeMessage(
			{ ...place, sponsored: place.sponsored || place.kind === "ad" },
			c.req.valid("json").pushText,
			// The panel without a login runs on localhost: never notify real users from there
			c.env.ADMIN_NO_LOGIN === "1",
		);
		try {
			await fcmSender(c.env.FIREBASE_SERVICE_ACCOUNT)(message);
		} catch (cause) {
			console.error("place push: send failed", { id: place.id, error: String(cause) });
			throw new UpstreamError("Notification not sent", { cause });
		}
		const pushedAt = new Date().toISOString();
		await markPushed(c.env.DB, place.id, pushedAt);
		console.log("place push: sent", { id: place.id });
		return c.json({ pushedAt });
	})

	.get("/api/stats", hidden, query({ days: z.coerce.number().int().min(1).max(366).default(30) }), async (c) =>
		c.json(await readStats(c.env.DB, c.req.valid("query").days)),
	)

	// shortcut: lists up to 1000 icons, page through the list when the library ever gets that big
	.get("/api/icons", hidden, async (c) => {
		const { keys } = await c.env.IMAGES_KV.list({ prefix: "icon-" });
		return c.json({ icons: keys.map((key) => key.name) });
	})
	.delete("/api/icons/:key", hidden, slugParam("key", IMAGE_KEY), async (c) => {
		const { key } = c.req.valid("param");
		if (await imageInUse(c.env.DB, key)) {
			return errorResponse(c, 400, { error: "Icon in use", code: "INVALID_PARAMETER", param: "iconInUse" });
		}
		await c.env.IMAGES_KV.delete(key);
		return c.body(null, 204);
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
