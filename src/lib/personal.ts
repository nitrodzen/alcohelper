import type { GeneratedRecipe } from "@/types/app";
import { ingredientKey } from "./inventory";

export const ratings = ["Понравилось", "Слишком сладко", "Крепковато", "Хочу ещё"] as const;
export type Rating = (typeof ratings)[number];
export type BarEntry = {
  id: string;
  key: string;
  type: string;
  data: { name: string; amount?: string; rating?: Rating; recipe?: GeneratedRecipe; count?: number };
};

export function versionKey(recipe: GeneratedRecipe) {
  return JSON.stringify([
    recipe.title,
    recipe.matchType === "SUBSTITUTION",
    recipe.ingredients.map((i) => [ingredientKey(i.name), i.amount]),
  ]);
}

export function personalize(entries: BarEntry[]) {
  return entries
    .filter((item) => item.type === "rating" || item.type === "pour")
    .map((item) => ({
      title: item.data.name,
      rating: item.data.rating,
      portions: item.data.count,
      ingredients: item.data.recipe?.ingredients.map((i) => [i.name, i.amount]),
    }));
}
