export type LocationIqPlace = {
	lat: string;
	lon: string;
	class: string;
	type: string;
	display_place: string;
	address: { name?: string; house_number?: string; road?: string; suburb?: string; city?: string };
};

/** In OSM these two cover most of the city, so as a district they only mislead. */
const VAGUE_SUBURBS = ["Stare Miasto", "Nowe Miasto"];
/** Streets of the former villages carry the village in their name ("Zawada-Szkolna"); OSM's district only repeats or contradicts it. */
const VILLAGE_STREET =
	/^(Barcikowice|Drzonków|Jany|Jarogniewice|Jeleniów|Kiełpin|Krępa|Łężyca|Ługowo|Marzęcin|Nowy Kisielin|Ochla|Przylep|Racula|Stary Kisielin|Sucha|Zatonie|Zawada) ?- ?/;

export const inZielonaGora = (p: LocationIqPlace) => p.address.city === "Zielona Góra";

/** "Wrocławska 12" for an address; a named place keeps its name and gets the street as detail. The district follows when it helps. */
export function toPlace(p: LocationIqPlace) {
	const { address: a } = p;
	const street = [a.road, a.house_number].filter(Boolean).join(" ");
	const isAddress = !a.name || a.name === a.road;
	const name = isAddress ? street || p.display_place : a.name ?? p.display_place;
	const showSuburb = !VAGUE_SUBURBS.includes(a.suburb ?? "") && !VILLAGE_STREET.test(a.road ?? name);
	return {
		name,
		detail: [isAddress ? undefined : street, showSuburb ? a.suburb : undefined].filter(Boolean).join(", "),
		kind: `${p.class}/${p.type}`,
		location: { x: Number(p.lon), y: Number(p.lat) },
	};
}
