import { decodeEntities } from "../../../lib/entities";
import { z } from "../../../lib/zod";

export { decodeEntities };

/** Upstream text field: entities decoded. */
export const zText = z.string().transform(decodeEntities);

/** Upstream text field: entities decoded and padding trimmed (line numbers are `"27   "`). */
export const zTrimmedText = z
	.string()
	.transform((s) => decodeEntities(s).trim());

/** XML attribute holding an integer. */
export const zIntAttr = z.coerce.number().int();

/** fast-xml-parser turns an empty element into "" — normalise to an object. */
export const asObject = (v: unknown) => (v && typeof v === "object" ? v : {});

export { z, zLocation } from "../../../lib/zod";
