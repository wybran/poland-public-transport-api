const FORMATS = [
	{ type: "image/png", magic: [0x89, 0x50, 0x4e, 0x47], prefix: "icon-", extension: ".png" },
	{ type: "image/jpeg", magic: [0xff, 0xd8, 0xff], prefix: "poster-", extension: ".jpg" },
];

/** KV key for an uploaded image (the panel sends icons as PNG, posters as JPEG), or null when it's something else. */
export async function imageKey(bytes: Uint8Array<ArrayBuffer>, contentType: string | undefined) {
	const format = FORMATS.find((f) => f.type === contentType && f.magic.every((byte, i) => bytes[i] === byte));
	if (!format) return null;
	const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
	const hex = Array.from(hash.slice(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join("");
	return `${format.prefix}${hex}${format.extension}`;
}
