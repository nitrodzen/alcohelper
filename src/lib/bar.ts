import {
  findMatchingInventoryItem,
  ingredientKey,
  normalizeAmount,
  parseRecipeAmount,
  type InventoryForAI,
} from "./inventory";
import type { GeneratedRecipe, MissingIngredient } from "@/types/app";
import { isBlockingTool } from "./tools";

export type Debit = { id: string; name: string; before: number; after: number; unit: string; version: string };
const units = {
  VOLUME: "мл",
  MASS: "г",
  COUNT: "шт",
  DROPS: "капель",
  CUBES: "кубиков",
  SPOONS: "ложки",
  WEDGES: "дольки",
};
const round = (n: number) => Math.round(n * 100) / 100;

export function scaled(amount: string, count: number) {
  if (count === 1) return amount;
  if (!parseRecipeAmount(amount)) return /\d/.test(amount) ? count + " × (" + amount + ")" : amount;
  return amount.replace(/\d+(?:[.,]\d+)?/g, (n) => String(round(Number(n.replace(",", ".")) * count)));
}

// Reserve each tracked amount once, even when two recipe lines use the same bottle.
export function planPour(
  recipe: Pick<GeneratedRecipe, "ingredients" | "tools">,
  inventory: (InventoryForAI & { updatedAt?: string })[],
  count = 1,
) {
  const debits = new Map<string, Debit>();
  const reserved = new Map<string, number>();
  const missing: (MissingIngredient & { kind: "INGREDIENT"; reason: "ABSENT" | "INSUFFICIENT" })[] = [];
  const unchecked: string[] = [];
  const rows = recipe.ingredients.map((ingredient) => {
    const { name, optional } = ingredient;
    const amount = scaled(ingredient.amount, count);
    const matches = inventory
      .filter((item) => findMatchingInventoryItem(name, [item], ["ALCOHOL", "INGREDIENT"]))
      .sort((a, b) => Number(b.id === ingredient.inventoryItemId) - Number(a.id === ingredient.inventoryItemId));
    const needed = parseRecipeAmount(ingredient.amount);
    let remaining = (needed?.value ?? 0) * count;
    let available = 0;
    let unknown = false;
    const used: string[] = [];
    for (const item of matches) {
      if (item.quantity === 0 || optional) continue;
      const unit = item.unit && normalizeAmount(1, item.unit);
      if (!unit || !needed || unit.family !== needed.family || item.quantity == null || !item.unit) {
        unknown = true;
        continue;
      }
      const current = reserved.get(item.id) ?? item.quantity;
      const stock = current * unit.value;
      available += stock;
      if (stock <= 0 || remaining <= 1e-6) continue;
      const take = Math.min(stock, remaining);
      remaining -= take;
      used.push(item.name);
      const raw = current - take / unit.value;
      reserved.set(item.id, raw);
      // Do not round a small pour in litres to zero or debit more than shown.
      if (Math.abs(raw - round(raw)) > 1e-6 && item.unit !== "мл") {
        unchecked.push(name);
        continue;
      }
      debits.set(item.id, {
        id: item.id,
        name: item.name,
        before: item.quantity,
        after: round(raw),
        unit: item.unit,
        version: item.updatedAt ?? "",
      });
    }
    const short = !optional && !unknown && (!needed || remaining > 1e-6);
    const uncertain = !optional && unknown && (!needed || remaining > 1e-6);
    if (uncertain) unchecked.push(name);
    const deficit = needed && available > 0 ? round(remaining) + " " + units[needed.family] : amount;
    if (short) {
      missing.push({
        name,
        amount: deficit,
        kind: "INGREDIENT",
        reason: matches.length ? "INSUFFICIENT" : "ABSENT",
        ...(matches.length && needed ? { availableAmount: round(available) + " " + units[needed.family] } : {}),
      });
    }
    return { name, amount, optional, short, uncertain, deficit, used };
  });
  const tools = recipe.tools.filter(
    (tool) =>
      !tool.optional &&
      !findMatchingInventoryItem(
        tool.name,
        inventory.filter((i) => i.quantity !== 0),
        ["TOOL"],
      ),
  );
  const blocking = tools.filter((t) => isBlockingTool(t.name));
  return {
    rows,
    missing,
    tools,
    blocking,
    unchecked: [...new Set(unchecked)],
    debits: [...debits.values()],
    ready: !!rows.length && !missing.length && !blocking.length,
  };
}

export function shoppingIdeas(recipes: GeneratedRecipe[], inventory: InventoryForAI[]) {
  const ideas = new Map<string, { name: string; titles: string[] }>();
  for (const recipe of recipes) {
    const { missing, blocking } = planPour(recipe, inventory);
    const gaps = [...missing, ...blocking];
    if (gaps.length !== 1) continue;
    const key = ingredientKey(gaps[0].name);
    const idea = ideas.get(key) ?? { name: gaps[0].name, titles: [] };
    if (!idea.titles.includes(recipe.title)) idea.titles.push(recipe.title);
    ideas.set(key, idea);
  }
  return [...ideas.values()].sort((a, b) => b.titles.length - a.titles.length);
}
