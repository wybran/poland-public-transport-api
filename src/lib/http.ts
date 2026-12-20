import { cors as honoCors } from "hono/cors";

export const REQUEST_HEADERS = {
	"User-Agent":
		"Non-commercial Poland Public Transport API; Contact at: https://github.com/konhi/poland-public-transport-api",
};

/**
 * CORS only for our website (a place's link opened without the app) and local dev (e.g. `expo start --web`): other websites' browser JS is refused.
 * Native apps, servers and curl don't do CORS — this doesn't block them (rate limits do).
 */
export const cors = () =>
	honoCors({
		origin: (origin) =>
			origin === "https://mzk.wybran.dev" || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ? origin : null,
		exposeHeaders: ["*"],
	});
