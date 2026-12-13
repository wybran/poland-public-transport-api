import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseFeed, serviceDates } from "./feed-check.ts";

const days = (...dates: string[]) => new Set(dates);

test("service dates: weekdays in the range, plus added and minus removed exceptions", () => {
	const dates = serviceDates(
		// 2026-12-28 is a Monday
		[{ service_id: "RO", start_date: "20261228", end_date: "20261231", monday: "1", tuesday: "1", wednesday: "0", thursday: "1" }],
		[
			{ service_id: "RO", date: "20261229", exception_type: "2" },
			{ service_id: "SW", date: "20270101", exception_type: "1" },
		],
	);
	assert.deepEqual([...dates], ["2026-12-28", "2026-12-31", "2027-01-01"]);
});

test("a new feed that covers today replaces the last one", () => {
	assert.deepEqual(chooseFeed({ dates: days("2026-12-28"), trips: 900 }, { dates: days("2026-12-28"), trips: 1000 }, "2026-12-28"), { use: "fresh" });
});

test("a new feed starting after today keeps the last one while it still covers today", () => {
	const result = chooseFeed({ dates: days("2027-01-01"), trips: 1000 }, { dates: days("2026-12-28"), trips: 1000 }, "2026-12-28");
	assert.equal(result.use, "last");
});

test("a new feed that lost most trips keeps the last one", () => {
	assert.equal(chooseFeed({ dates: days("2026-12-28"), trips: 100 }, { dates: days("2026-12-28"), trips: 1000 }, "2026-12-28").use, "last");
});

test("once the last feed has run out, the new one wins whatever it is", () => {
	assert.equal(chooseFeed({ dates: days("2027-01-05"), trips: 10 }, { dates: days("2026-12-31"), trips: 1000 }, "2027-01-02").use, "fresh");
	assert.equal(chooseFeed({ dates: days("2027-01-05"), trips: 10 }, undefined, "2027-01-02").use, "fresh");
});
