import { z, zLocation } from "./common";

// Response schemas for the GTFS-based timetable routes (documentation only —
// the data is validated when it's built by scripts/gtfs/build.ts).

const zDayType = z.string().meta({
	description:
		"MZK day type: RO = working day (school), SW = Saturday, DS = Sunday/holiday, RW = working day (no school)",
	example: "RO",
});

export const zCalendarResponse = z.object({
	feed: z.object({
		publisher: z.string(),
		version: z.string(),
		validFrom: z.string(),
		validTo: z.string(),
		publishedAt: z.string().nullable().meta({
			description:
				"When MZK published this timetable (ISO 8601) — show this as the timetable's date",
			example: "2026-11-23T06:10:54.000Z",
		}),
		generatedAt: z.string().meta({
			description: "When this API last rebuilt the data (changes on every deploy)",
		}),
	}),
	days: z.array(
		z.object({
			date: z.string(),
			dayType: zDayType,
			serviceId: z.string(),
		}),
	),
});

const zLineColors = {
	color: z.string().meta({
		description: "Line colour, `#RRGGBB` — assigned by this API (MZK publishes none), stable per line",
		example: "#0072B2",
	}),
	textColor: z.string().meta({
		description: "Text colour readable on `color` (black or white)",
		example: "#FFFFFF",
	}),
};

export const zLinesResponse = z.object({
	lines: z.array(z.object({ id: z.string(), name: z.string(), ...zLineColors })),
});

export const zLineResponse = z.object({
	id: z.string(),
	name: z.string(),
	...zLineColors,
	variants: z.array(
		z.object({
			directionId: z.number(),
			headsign: z.string(),
			shapeId: z.string().nullable().meta({
				description: "Use with /v1/zg/shapes/{shapeId} to draw the route",
			}),
			tripCount: z.number().meta({
				description: "Trips in the feed following this stop sequence — the most common variants come first",
			}),
			stops: z.array(
				z.object({
					id: z.number(),
					name: z.string(),
					onRequest: z.boolean().optional().meta({ description: "Request stop (na żądanie) on this variant" }),
					dropOffOnly: z.boolean().optional().meta({ description: "Passengers only get off here on this variant" }),
				}),
			),
		}),
	),
});

const zTime = z.object({
	time: z.string().meta({ description: "HH:MM, 24h", example: "21:13" }),
	nextDay: z.boolean().meta({
		description: "Departure is after midnight but belongs to this service day",
	}),
});

export const zScheduleResponse = z.object({
	date: z.string(),
	dayTypes: z.array(zDayType),
	stop: z.object({ id: z.number(), name: z.string() }),
	departures: z.array(
		zTime.extend({
			lineNumber: z.string(),
			headsign: z.string(),
			courseId: z.number().meta({
				description: "Same as courseId in the live API — use with /v1/zg/courses/{courseId}",
			}),
			onRequest: z.boolean().meta({ description: "Request stop (na żądanie)" }),
			dropOffOnly: z.boolean(),
			directionId: z.number().optional().meta({
				description: "Direction of the trip (0/1), as in /v1/zg/lines/{lineId} variants — a line may stop here both ways",
			}),
			marks: z.array(z.string()).meta({
				description:
					"MZK's own trip marks as on the paper timetable (e.g. [\"B\", \"k\"]), explained in `legend`. Only with a single `line`; empty when unmarked or MZK didn't answer",
			}),
		}),
	),
	legend: z
		.array(z.object({ mark: z.string(), text: z.string() }))
		.meta({ description: "What the `marks` mean, in MZK's words (Polish). Empty without marks" }),
});

export const zCourseResponse = z.object({
	date: z.string(),
	dayType: zDayType,
	courseId: z.number(),
	lineNumber: z.string(),
	headsign: z.string(),
	directionId: z.number(),
	shapeId: z.string().nullable(),
	stops: z.array(
		z.object({
			sequence: z.number(),
			id: z.number(),
			name: z.string(),
			arrival: zTime,
			departure: zTime,
			onRequest: z.boolean(),
			noPickup: z.boolean(),
			noDropOff: z.boolean(),
		}),
	),
	path: z.array(zLocation).meta({ description: "Route geometry, empty if unknown" }),
});

export const zShapeResponse = z.object({
	id: z.string(),
	path: z.array(zLocation),
});

export const zTimetableBundleResponse = z
	.object({
		format: z.number().meta({ description: "Bundle format; apps re-download when it changes" }),
		feed: zCalendarResponse.shape.feed,
		days: zCalendarResponse.shape.days,
		stops: z.array(
			z.object({
				id: z.number(),
				name: z.string(),
				lat: z.number(),
				lon: z.number(),
				lines: z.array(z.string()).meta({ description: "Empty = no bus stops here" }),
				directions: z.array(z.string()),
			}),
		),
		lines: z.array(zLineResponse),
		shapes: z.record(z.string(), z.array(z.array(z.number()))).meta({
			description: "shapeId → [lat, lon] points",
		}),
		trips: z.array(z.array(z.unknown())).meta({
			description:
				"`[courseId, serviceId, lineId, headsign, directionId, shapeId | null, stopTimes]`. stopTimes is flat: `stopId, arrival, departure, flags` per stop; times in minutes after the service day's midnight (may pass 1440); flags: 1 = request stop, 2 = no pickup, 4 = no drop-off.",
		}),
	})
	.meta({
		description:
			"The whole timetable for offline use (~7 MB, ~1.3 MB gzipped). Fetch once per `feed.version` from /v1/zg/calendar (and when `format` changes).",
	});
