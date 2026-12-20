import type { NewsPushEnv } from "../providers/zielona-gora/news-push";

/** Hono environment shared by every router: Worker bindings from wrangler.jsonc. */
export type AppEnv = {
	Bindings: Cloudflare.Env &
		NewsPushEnv & {
		/** LocationIQ access token for /geocode — a secret (`.dev.vars` locally, `wrangler secret put` in production). */
		LOCATIONIQ_TOKEN?: string;
		/** Cloudflare Access in front of /admin: `https://<team>.cloudflareaccess.com` and the application's AUD tag. */
		ACCESS_TEAM_DOMAIN?: string;
		ACCESS_AUD?: string;
		/** "1" in .dev.vars only: the panel without a login on localhost. */
		ADMIN_NO_LOGIN?: string;
	};
};
