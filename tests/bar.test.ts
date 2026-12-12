import { describe, it, expect, vi } from "vitest";
import { zodTextFormat } from "openai/helpers/zod";
import {
  buildLocalRecipeInventoryAssessment as assess,
  lookupRecipe,
  normalizeAiAssessment,
  rankedRecipes,
  responseSchemas,
} from "@/lib/ai";
import { catalog, catalogRecipe } from "@/lib/catalog";
import { planPour, shoppingIdeas, scaled } from "@/lib/bar";
import { heuristicNormalizeItem, hasSufficientInventoryAmount, type InventoryForAI } from "@/lib/inventory";
import { generatedRecipeSchema } from "@/lib/recipe";
import { versionKey } from "@/lib/personal";

const item = (name: string, quantity: number | null = 100): InventoryForAI => ({
  ...heuristicNormalizeItem({ name, kind: "ALCOHOL", quantity, unit: "мл" }),
  id: name,
});
const vodka = item("Водка");
const ice = { ...item("Лёд"), kind: "INGREDIENT" as const, unit: "кубики" };
const recipe = catalogRecipe("коктейль черный русский")!;
const bar = [vodka, item("Kahlúa", 30), ice];

describe("bar rules", () => {
  it("uses the actual OpenAI formatter with all strict response schemas", () => {
    for (const [name, schema] of Object.entries(responseSchemas)) {
      const format = zodTextFormat(schema, name);
      expect(format.strict).toBe(true);
      expect(format.type).toBe("json_schema");
    }
  });
  it("requires a real source for recipes outside the checked catalog", async () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    try {
      expect((await lookupRecipe([], "что-то неизвестное")).status).toBe("FAILED");
      for (const prompt of ["коктейль черный русский", "джонни сильверхенд", "Johnny Silverhand"]) {
        const result = await lookupRecipe([], prompt);
        expect(result).toMatchObject({ status: "SUCCESS", sourceStatus: "VERIFIED", makeability: "CANNOT_MAKE" });
        expect(result.recipe.ingredients.length).toBeGreaterThan(1);
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it("validates every catalog entry and attributes the selected version", () => {
    for (const c of catalog) {
      expect(generatedRecipeSchema.parse(c.recipe).sources[0].url).toMatch(/^https:/);
    }
    expect(catalogRecipe("белый русский")?.sources[0].url).toContain("2093/");
    expect(catalogRecipe("безалкогольный черный русский")).toBeUndefined();
  });
  it.each(["Кофе", "Coffee", "Coffee syrup", "Шоколадный ликёр", "Ginger beer"])(
    "does not mistake %s for coffee liqueur",
    (name) => {
      const a = assess(recipe, [vodka, ice, { ...item(name), description: "coffee liqueur" }]);
      expect(a.makeability).not.toContain("AVAILABLE");
      expect(a.adaptedRecipe).toBeNull();
    },
  );
  it("prevents zero stock with arbitrary units", () => {
    expect(hasSufficientInventoryAmount("1 oz", item("Vodka", 0))).toBe(false);
    expect(hasSufficientInventoryAmount("1 oz", item("Vodka", 29))).toBe(false);
    expect(hasSufficientInventoryAmount("для подачи", item("Vodka", 0))).toBe(false);
    expect(assess(recipe, [vodka, ice, item("Tia Maria", 0)]).substitutionOptions).toEqual([]);
  });
  it("reserves quantities across duplicate rows, scales ranges and only buys the difference", () => {
    expect(planPour(recipe, bar, 2).missing[0].amount).toBe("10 мл");
    expect(scaled("2–3 капли", 2)).toBe("4–6 капли");
    const double = { ...recipe, ingredients: [...recipe.ingredients, recipe.ingredients[1]] };
    expect(assess(double, bar).shoppingList).toMatchObject([{ name: "Кофейный ликёр", amount: "10 мл" }]);
    expect(planPour(double, [...bar, item("Калуа", 10)]).ready).toBe(true);
    expect(planPour(recipe, bar).debits.map((d) => d.after)).toEqual([50, 10]);
    expect(planPour(recipe, bar).unchecked).toEqual(["Лёд"]);
  });
  it("keeps a close replacement distinct and protects against a model override", () => {
    const inventory = [vodka, ice, item("Tia Maria"), item("Шоколадный ликёр")];
    const local = assess(recipe, inventory);
    expect(local.makeability).toBe("AVAILABLE_WITH_SUBSTITUTIONS");
    expect(versionKey(recipe)).not.toBe(versionKey(local.adaptedRecipe!));
    const tasteImpact = { level: "LOW" as const, summary: "OK" };
    const proposed = {
      original: "Кофейный ликёр",
      substituteInventoryItemId: "Шоколадный ликёр",
      tasteImpact,
      recommended: true,
      note: "test",
    };
    for (const id of ["Шоколадный ликёр", "missing-id", "Водка"]) {
      const assessment = normalizeAiAssessment(recipe, inventory, local, {
        makeability: "AVAILABLE_WITH_SUBSTITUTIONS",
        tasteImpact,
        warnings: [],
        substitutionOptions: [{ ...proposed, substituteInventoryItemId: id }],
      });
      expect(assessment.adaptedRecipe).toBeNull();
    }
  });
  it("orders exact matches first and excludes weak substitutions", () => {
    const options = rankedRecipes([
      {
        ...recipe,
        title: "medium",
        makeability: "AVAILABLE_WITH_SUBSTITUTIONS",
        tasteImpact: { level: "MEDIUM", summary: "" },
      },
      {
        ...recipe,
        title: "close",
        makeability: "AVAILABLE_WITH_SUBSTITUTIONS",
        tasteImpact: { level: "LOW", summary: "" },
      },
      { ...recipe, title: "exact", makeability: "AVAILABLE" },
    ]);
    expect(options.map((r) => r.title)).toEqual(["exact", "close"]);
  });
  it("counts unique recipes that need exactly one purchase", () => {
    expect(shoppingIdeas([...catalog.map((c) => c.recipe), recipe], [ice, vodka])).toEqual([
      { name: "Кофейный ликёр", titles: ["Чёрный русский"] },
    ]);
  });
});
