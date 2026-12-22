import assert from "node:assert/strict";
import { test } from "node:test";
import { busSize } from "./bus-size.ts";

test("the fleet number tells the bus's size", () => {
	for (const id of [31, 36]) assert.equal(busSize(id), "mini");
	for (const id of [101, 105, 301, 314, 343, 344, 357, 404, 412]) assert.equal(busSize(id), "standard");
	for (const id of [451, 454, 470, 501, 504]) assert.equal(busSize(id), "articulated");
});

test("a number outside the known fleet has no size", () => {
	for (const id of [0, 37, 358, 405, 452, 471, 505]) assert.equal(busSize(id), null);
});
