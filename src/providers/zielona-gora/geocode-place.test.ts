import assert from "node:assert/strict";
import { test } from "node:test";
import { inZielonaGora, type LocationIqPlace, toPlace } from "./geocode-place.ts";

const raw = (address: LocationIqPlace["address"]): LocationIqPlace => ({
	lat: "51.9",
	lon: "15.5",
	class: "highway",
	type: "residential",
	display_place: address.name ?? "",
	address: { city: "Zielona Góra", ...address },
});
const label = (address: LocationIqPlace["address"]) => {
	const { name, detail } = toPlace(raw(address));
	return [name, detail];
};

test("only Zielona Góra passes, not the towns around it", () => {
	assert.equal(inZielonaGora(raw({ name: "Łężycka", suburb: "Chynów" })), true);
	assert.equal(inZielonaGora(raw({ name: "Łężycka", city: "Czerwieńsk" })), false);
});

test("a street gets its district, unless that is most of the city", () => {
	assert.deepEqual(label({ name: "Łężycka", suburb: "Chynów" }), ["Łężycka", "Chynów"]);
	assert.deepEqual(label({ name: "Marii Skłodowskiej-Curie", suburb: "Chynów" }), ["Marii Skłodowskiej-Curie", "Chynów"]);
	assert.deepEqual(label({ name: "Hiszpańska", suburb: "Stare Miasto" }), ["Hiszpańska", ""]);
});

test("a street with the village in its name gets no district", () => {
	assert.deepEqual(label({ name: "Zawada-Szkolna", suburb: "Zawada" }), ["Zawada-Szkolna", ""]);
	assert.deepEqual(label({ name: "Zatonie-Lipowa", suburb: "Sucha" }), ["Zatonie-Lipowa", ""]);
	assert.deepEqual(label({ name: "Zespół Edukacyjny nr 5", road: "Ochla-Szkolna", suburb: "Ochla" }), ["Zespół Edukacyjny nr 5", "Ochla-Szkolna"]);
});

test("a named place gets its street, an address does not repeat it", () => {
	const address = { house_number: "12a", road: "Wrocławska", suburb: "Stare Miasto" };
	assert.deepEqual(label({ ...address, name: "Palmiarnia" }), ["Palmiarnia", "Wrocławska 12a"]);
	assert.deepEqual(label({ ...address, name: "Wrocławska" }), ["Wrocławska 12a", ""]);
});
