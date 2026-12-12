import { createHash } from "node:crypto";
import { z } from "zod";
import { buildAvailabilityInventorySnapshot } from "./availability-freshness";
import type { InventoryForAI } from "./inventory";
import { prisma } from "./prisma";
import { makeabilityStatusSchema, tasteImpactSchema, type GeneratedRecipe } from "./recipe";

// The model judges taste only. Never let it author inventory balances or an unchecked recipe.
export const recipeLookupAssessmentSchema = z.object({
  makeability: makeabilityStatusSchema,
  substitutionOptions: z
    .array(
      z.object({
        original: z.string().min(1).max(120),
        substituteInventoryItemId: z.string().min(1).max(120),
        note: z.string().max(250),
        tasteImpact: tasteImpactSchema,
        recommended: z.boolean(),
      }),
    )
    .max(16),
  tasteImpact: tasteImpactSchema,
  warnings: z.array(z.string().trim().min(1).max(300)).max(6),
});

type Judgment = z.infer<typeof recipeLookupAssessmentSchema>;
const cacheEntry = z.object({ fingerprint: z.string(), judgment: recipeLookupAssessmentSchema });
const pending = new Map<string, Promise<Judgment>>();
const digest = (data: unknown) => createHash("sha256").update(JSON.stringify(data)).digest("hex");

export function cachedTasteAssessment(
  userId: string,
  recipe: GeneratedRecipe,
  inventory: InventoryForAI[],
  policy: { model: string; effort?: string; instructions: string },
  evaluate: () => Promise<Judgment | null>,
): Promise<Judgment> {
  // One private slot per drink. Recheck the exact recipe and bar before reusing its judgment.
  const key = digest(recipe.title);
  const scope = { userId, type: "taste-assessment", key };
  const items = buildAvailabilityInventorySnapshot(inventory.map((item) => ({ ...item, abv: item.abv ?? null })));
  const fingerprint = digest({ version: 1, policy, recipe, items });
  const requestId = digest([userId, fingerprint]);
  const active = pending.get(requestId);
  if (active) return active;

  async function resolve() {
    const where = { userId_type_key: scope };
    try {
      const row = await prisma.barEvent.findUnique({ where, select: { data: true } });
      const hit = cacheEntry.safeParse(row?.data);
      if (hit.success && hit.data.fingerprint === fingerprint) return hit.data.judgment;
    } catch {
      console.warn("Taste cache read unavailable");
    }

    const judgment = recipeLookupAssessmentSchema.parse(await evaluate());
    const data = { fingerprint, judgment };
    try {
      await prisma.barEvent.upsert({
        where,
        create: { ...scope, data },
        update: { data, createdAt: new Date() },
      });
    } catch {
      console.warn("Taste cache write unavailable");
    }
    return judgment;
  }

  const result = resolve().finally(() => pending.delete(requestId));
  pending.set(requestId, result);
  return result;
}
