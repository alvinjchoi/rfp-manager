import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDatabase, type DatabaseHandle } from "@/db";
import { appSettings } from "@/db/schema";

const BRAND_SETTINGS_KEY = "brand_config";

export const brandConfigSchema = z.object({
  companyName: z.string().trim().max(120).default(""),
  contactName: z.string().trim().max(120).default(""),
  contactEmail: z.string().trim().max(160).default(""),
  address: z.string().trim().max(240).default(""),
  /** Data URL (`data:image/png;base64,...`, `jpeg`, `webp`, or `svg+xml`) for light-on-dark cover logo. */
  logoDataUrl: z
    .string()
    .trim()
    .max(500_000)
    .refine(
      (val) =>
        !val ||
        /^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(val),
      "Logo must be a base64 image data URL (png, jpeg, webp, or svg+xml).",
    )
    .default(""),
});

export type BrandConfig = z.infer<typeof brandConfigSchema>;

export const EMPTY_BRAND_CONFIG: BrandConfig = {
  companyName: "",
  contactName: "",
  contactEmail: "",
  address: "",
  logoDataUrl: "",
};

export function loadBrandConfig(
  handle: DatabaseHandle = getDatabase(),
): BrandConfig {
  const row = handle.db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, BRAND_SETTINGS_KEY))
    .get();
  if (!row) return EMPTY_BRAND_CONFIG;
  try {
    return brandConfigSchema.parse(JSON.parse(row.valueJson));
  } catch {
    return EMPTY_BRAND_CONFIG;
  }
}

export function saveBrandConfig(
  input: Partial<BrandConfig>,
  handle: DatabaseHandle = getDatabase(),
): BrandConfig {
  const next = brandConfigSchema.parse(input);
  handle.db
    .insert(appSettings)
    .values({
      key: BRAND_SETTINGS_KEY,
      valueJson: JSON.stringify(next),
      updatedAt: Date.now(),
    })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: {
        valueJson: JSON.stringify(next),
        updatedAt: Date.now(),
      },
    })
    .run();
  return next;
}
