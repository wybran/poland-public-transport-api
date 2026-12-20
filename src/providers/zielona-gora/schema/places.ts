import { z, zLocation } from "../../../lib/zod.ts";

/** Key of an uploaded image: kind, hash of its bytes, format. */
export const IMAGE_KEY = /^(icon-[0-9a-f]{32}\.png|poster-[0-9a-f]{32}\.jpg)$/;

/** Key in a place's link, see migrations/0002. */
export const SHARE_KEY = /^[0-9a-f]{16}$/;

const zDay = z.iso.date();
const zMinute = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "expected YYYY-MM-DDTHH:MM");

const isHttps = (value: string) => URL.canParse(value) && new URL(value).protocol === "https:";

/** What the panel saves. */
export const zPlaceInput = z
	.object({
		kind: z.enum(["event", "place", "ad"]),
		sponsored: z.boolean(),
		enabled: z.boolean(),
		title: z.string().trim().min(1).max(80),
		category: z.string().trim().min(1).max(30).nullable(),
		body: z.string().trim().min(1).max(3000),
		notice: z.boolean(),
		points: z
			.array(zLocation.extend({ x: z.number().min(-180).max(180), y: z.number().min(-90).max(90) }))
			.max(100),
		icon: z.string().regex(IMAGE_KEY).startsWith("icon-").nullable(),
		poster: z.string().regex(IMAGE_KEY).startsWith("poster-").nullable(),
		posterAlt: z.string().trim().min(1).max(500).nullable(),
		actionLabel: z.string().trim().min(1).max(30).nullable(),
		actionUrl: z.string().max(500).refine(isHttps, "expected an https:// address").nullable(),
		visibleFrom: zDay,
		visibleTo: zDay,
		eventStart: zMinute.nullable(),
		eventEnd: zMinute.nullable(),
	})
	.superRefine((place, ctx) => {
		const fail = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
		if (!place.notice && place.points.length === 0) fail("points", "needs a point on the map or a notice");
		if (place.points.length > 0 && !place.icon) fail("icon", "a point on the map needs an icon");
		if (place.poster && !place.posterAlt) fail("posterAlt", "a poster needs a description");
		if (!place.actionLabel !== !place.actionUrl) fail("actionUrl", "a button needs both a label and an address");
		if (place.visibleTo < place.visibleFrom) fail("visibleTo", "ends before it starts");
		if (place.kind === "event" && !place.eventStart) fail("eventStart", "an event needs its date");
		if (place.eventEnd && (!place.eventStart || place.eventEnd < place.eventStart)) {
			fail("eventEnd", "ends before it starts");
		}
	});

export type PlaceInput = z.infer<typeof zPlaceInput>;

const zImagePath = z.string().nullable().meta({
	description: "Path on this API; the image behind a path never changes",
	example: "/v1/zg/images/icon-0123456789abcdef0123456789abcdef.png",
});

export const zPlace = z.object({
	id: z.number(),
	kind: z.enum(["event", "place", "ad"]),
	sponsored: z.boolean().meta({ description: "Paid for: must be labelled as an ad, whatever its `kind`" }),
	title: z.string(),
	category: z.string().nullable().meta({ description: "Short label, e.g. `Kwiatomat`" }),
	body: z.string().meta({ description: "Plain text with line breaks, in Polish" }),
	notice: z.boolean().meta({ description: "Show as a card over the map too" }),
	points: z.array(zLocation).meta({ description: "Where to draw `icon`; empty = not on the map" }),
	icon: zImagePath,
	poster: zImagePath,
	posterAlt: z.string().nullable().meta({ description: "Poster described for screen readers" }),
	action: z.object({ label: z.string(), url: z.string() }).nullable(),
	visibleTo: z.string().meta({ description: "Last day to show it, YYYY-MM-DD (Europe/Warsaw)" }),
	eventStart: z.string().nullable().meta({ description: "YYYY-MM-DDTHH:MM (Europe/Warsaw)" }),
	eventEnd: z.string().nullable(),
});

export const zPlacesResponse = z.object({
	places: z.array(
		zPlace.extend({ shareKey: z.string().meta({ description: "Its page: https://mzk.wybran.dev/wpis/<shareKey>" }) }),
	),
});

export const zSharedPlace = zPlace.extend({
	active: z.boolean().meta({ description: "`false` = a preview: switched off, not started yet or over" }),
});

export const zPushInput = z.object({ pushText: z.string().trim().min(1).max(180) });

export const zStatsInput = z.object({
	open: z.boolean().optional().meta({
		description: "`true` in the device's first report of the day: counts one active device",
	}),
	events: z
		.array(
			z.object({
				placeId: z.number().int().positive(),
				type: z.enum(["view", "click"]),
				count: z.number().int().min(1).max(100),
			}),
		)
		.max(50)
		.optional(),
});
