import { cors as honoCors } from "hono/cors";

export const REQUEST_HEADERS = {
	"User-Agent":
		"Non-commercial Poland Public Transport API; Contact at: https://github.com/konhi/poland-public-transport-api",
};

/**
 * CORS only for local dev (e.g. `expo start --web`): other websites' browser JS is refused.
 * Native apps, servers and curl don't do CORS — this doesn't block them (rate limits do).
 */
export const cors = () =>
	honoCors({
		origin: (origin) => (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ? origin : null),
		exposeHeaders: ["*"],
	});
