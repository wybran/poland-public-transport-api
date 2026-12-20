import type { FcmMessage } from "../../lib/fcm.ts";

/** The app's "App news" switch: one topic per app language. Entries are in Polish, so all of them get the same text. */
const LANGUAGES = ["pl", "en", "de", "uk"];

/** Notification about a place for everyone who turned "App news" on. `dev`: only development builds of the app. */
export function placeMessage(
	place: { id: number; title: string; sponsored: boolean; shareKey: string },
	text: string,
	dev: boolean,
): FcmMessage {
	return {
		condition: LANGUAGES.map((language) => `'${dev ? "dev-" : ""}news-${language}' in topics`).join(" || "),
		title: place.title,
		body: place.sponsored ? `Reklama · ${text}` : text,
		// Not `path`: app versions without this screen would open an "unmatched route" page, now they just open the map
		data: { place: place.shareKey },
		collapseId: `place-${place.id}`,
	};
}
