import { verifyWithJwks } from "hono/jwt";

type Keys = NonNullable<Parameters<typeof verifyWithJwks>[1]["keys"]>;

/**
 * Was this token issued by our Cloudflare Access application? Throws when not.
 * `ctx.access` would do it for us, but Workers with Static Assets don't get it.
 */
export const verifyAccessToken = (token: string, teamDomain: string, aud: string, keys?: Keys) =>
	verifyWithJwks(
		token,
		{
			...(keys ? { keys } : { jwks_uri: `${teamDomain}/cdn-cgi/access/certs` }),
			allowedAlgorithms: ["RS256"],
			verification: { iss: teamDomain, aud },
		},
		{ cf: { cacheTtl: 300, cacheEverything: true } } as RequestInit,
	);
