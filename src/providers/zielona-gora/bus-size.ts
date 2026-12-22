export const BUS_SIZES = ["mini", "standard", "articulated"] as const;
export type BusSize = (typeof BUS_SIZES)[number];

/**
 * MZK doesn't send a bus's length, but its fleet number gives the model away. Models and counts: mzk.zgora.pl/tabor,
 * numbers: the fleet table on MZK's Polish Wikipedia page. Add a row when MZK buys new buses.
 */
const FLEET: [from: number, to: number, size: BusSize][] = [
	[31, 36, "mini"], // Karsan e-JEST, 6 m
	[101, 105, "standard"], // ARP Pilea 10E, 10 m
	[301, 343, "standard"], // Ursus City Smile 12LFE
	[344, 357, "standard"], // Solaris Urbino 12 electric
	[404, 404, "standard"], // Mercedes Conecto LF
	[412, 412, "standard"], // Mercedes Conecto LF
	[451, 451, "articulated"], // Mercedes Conecto G
	[454, 470, "articulated"], // Mercedes Conecto G
	[501, 504, "articulated"], // Mercedes eCitaro G
];

/** null: a number not in the table, so a bus bought since. */
export const busSize = (vehicleId: number): BusSize | null =>
	FLEET.find(([from, to]) => vehicleId >= from && vehicleId <= to)?.[2] ?? null;
