/**
 * Layout and shapes of the static JSON files generated from MZK's GTFS feed
 * by `scripts/gtfs/build.ts` and served to the Worker as Static Assets.
 *
 * Shared by the build script (Node) and the Worker — keep it dependency-free.
 */

/** MZK's GTFS zip — downloaded by the build, mirrored by the Worker (/internal/gtfs.zip). */
export const GTFS_SOURCE_URL =
	"https://www.mzk.zgora.pl/storage/website/dla_deweloperow_gdttq.zip";

/** Trips are grouped into buckets so the feed fits the Static Assets file limit. */
export const TRIP_BUCKETS = 64;

export const GTFS_PATHS = {
	meta: "/gtfs/meta.json",
	calendar: "/gtfs/calendar.json",
	stops: "/gtfs/stops.json",
	stopLines: "/gtfs/stop-lines.json",
	stopDirections: "/gtfs/stop-directions.json",
	lines: "/gtfs/lines.json",
	line: (lineId: string) => `/gtfs/lines/${encodeURIComponent(lineId)}.json`,
	stopSchedule: (serviceId: string, stopId: number) =>
		`/gtfs/stops/${serviceId}/${stopId}.json`,
	tripBucket: (version: string, courseId: number) =>
		`/gtfs/trips/${version}/${courseId % TRIP_BUCKETS}.json`,
	shape: (shapeId: string) => `/gtfs/shapes/${encodeURIComponent(shapeId)}.json`,
	bundle: "/gtfs/bundle.json",
};

export type GtfsMeta = {
	publisher: string;
	feedVersion: string;
	validFrom: string; // YYYY-MM-DD
	validTo: string; // YYYY-MM-DD
	sourceUrl: string;
	sourceEtag: string | null;
	sourceLastModified: string | null;
	generatedAt: string; // ISO
};

/** Day type used by MZK: RO, SW, DS, RW (same codes as the live departures board). */
export type GtfsCalendarDay = {
	date: string; // YYYY-MM-DD
	serviceId: string; // e.g. "7387_RO"
	version: string; // e.g. "7387"
	dayType: string; // e.g. "RO"
};

export type GtfsStop = {
	id: number;
	name: string;
	lat: number;
	lon: number;
};

/** Stop id → line names (sorted) of every line stopping there in the feed. */
export type GtfsStopLines = Record<string, string[]>;

/** Stop id → most common headsigns of buses boarding there (busiest first, max 2) — tells same-named stops apart. */
export type GtfsStopDirections = Record<string, string[]>;

export type GtfsLine = {
	id: string;
	name: string;
};

export type GtfsLineStop = {
	id: number;
	name: string;
	/** Request stop (na żądanie). Missing in feeds built before it was added. */
	onRequest?: boolean;
	/** Passengers only get off here (e.g. an arrival-only terminus platform). Missing in older feeds. */
	dropOffOnly?: boolean;
};

export type GtfsLineVariant = {
	directionId: number;
	headsign: string;
	shapeId: string | null;
	/** How many trips in the feed follow exactly this stop sequence */
	tripCount: number;
	stops: GtfsLineStop[];
};

export type GtfsLineDetails = GtfsLine & {
	variants: GtfsLineVariant[];
};

/** One departure in a stop's schedule for a service day. */
export type GtfsDeparture = {
	/** GTFS time, may exceed 24:00 for trips after midnight, e.g. "25:10" */
	time: string;
	lineId: string;
	headsign: string;
	/** Same as `courseId` in the live API */
	courseId: number;
	onRequest: boolean;
	/** Bus only drops off here (last stop / alighting only) */
	dropOffOnly: boolean;
	/** GTFS direction of the trip (0/1). Missing in feeds built before it was added. */
	directionId?: number;
};

export type GtfsTripStop = {
	id: number;
	name: string;
	arrival: string;
	departure: string;
	onRequest: boolean;
	noPickup: boolean;
	noDropOff: boolean;
};

export type GtfsTrip = {
	courseId: number;
	serviceId: string;
	lineId: string;
	headsign: string;
	directionId: number;
	shapeId: string | null;
	stops: GtfsTripStop[];
};

/** Trips of one bucket, keyed by courseId. */
export type GtfsTripBucket = Record<string, GtfsTrip>;

/** Shape polyline as [lat, lon] pairs. */
export type GtfsShape = [number, number][];

/**
 * The whole timetable in one file, for apps to keep on the device (offline). Downloaded once per
 * `feed.version`; bump `format` on any breaking change so apps fetch it again.
 * Compact on purpose (~6 MB JSON, ~1.5 MB gzipped): trips carry stop times as flat numbers.
 */
export const BUNDLE_FORMAT = 1;

/** Stop flags in `GtfsBundleTrip` stop times. */
export const BUNDLE_STOP_FLAGS = { onRequest: 1, noPickup: 2, noDropOff: 4 } as const;

export type GtfsBundle = {
	format: number;
	feed: {
		publisher: string;
		version: string;
		validFrom: string;
		validTo: string;
		publishedAt: string | null;
		generatedAt: string;
	};
	days: { date: string; dayType: string; serviceId: string }[];
	/** Every GTFS stop; `lines` empty = no bus stops there. */
	stops: (GtfsStop & { lines: string[]; directions: string[] })[];
	lines: (GtfsLineDetails & { color: string; textColor: string })[];
	shapes: Record<string, GtfsShape>;
	/**
	 * `[courseId, serviceId, lineId, headsign, directionId, shapeId, stopTimes]`; stopTimes is flat:
	 * `stopId, arrival, departure, flags` per stop, times in minutes after the service day's midnight (may pass 1440).
	 */
	trips: [number, string, string, string, number, string | null, number[]][];
};
