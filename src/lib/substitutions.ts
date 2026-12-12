import { hasMatchingInventoryItem, hasSufficientInventoryAmount, normalizeText, type InventoryForAI } from "./inventory";
import type { MissingIngredient } from "@/types/app";
import type { SubstitutionOption, TasteImpact } from "./recipe";

export function ingredientRoleFromText(value: string): string | null {
  const text = normalizeText(value);

  if (text.match(/сироп|syrup/)) {
    if (text.match(/agave syrup|сироп агав/)) return "syrup-agave";
    if (text.match(/honey syrup|медовый сироп/)) return "syrup-honey";
    if (text.match(/simple syrup|sugar syrup|сахарный сироп|простой сироп/)) return "syrup-simple";
    return "syrup";
  }
  if (text.match(/sprite|7up|lemon lime soda|спрайт/)) return "mixer-lemon-lime";
  if (text.match(/лаймовый сок|сок лайма|lime juice/)) return "juice-lime";
  if (text.match(/лимонный сок|сок лимона|lemon juice/)) return "juice-lemon";
  if (text.match(/dark beer|темное пиво/)) return "beer-dark";
  if (text.match(/light beer|светлое пиво/)) return "beer-light";
  if (text.match(/white rum|light rum|белый ром|светлый ром/)) return "rum-white";
  if (text.match(/dark rum|black rum|spiced rum|темный ром|пряный ром/)) return "rum-dark";
  if (text.match(/(?:^| )(rum|ром)(?: |$)/)) return "rum";
  if (text.match(/vodka|водк/)) return "vodka";
  if (text.match(/(?:^| )(gin|джин)(?: |$)/)) return "gin";
  if (text.match(/tequila|текил/)) return "tequila";
  if (text.match(/whiskey|whisky|bourbon|виски|бурбон/)) return "whiskey";
  if (text.match(/kahlua|coffee liqueur|кофейный ликер|ликер кофейный|калуа|tia maria|mr black/))
    return "coffee-liqueur";
  if (text.match(/triple sec|cointreau|curacao|curaçao|orange liqueur|апельсиновый ликер/)) return "orange-liqueur";
  if (text.match(/chocolate liqueur|cream liqueur|сливочный ликер|шоколадный ликер|baileys|бейлис/))
    return "dessert-liqueur";
  if (text.match(/dry vermouth|сухой вермут/)) return "vermouth-dry";
  if (text.match(/sweet vermouth|rosso|сладкий вермут|красный вермут/)) return "vermouth-sweet";
  if (text.match(/vermouth|martini|вермут/)) return "vermouth";
  if (text.match(/orange bitters|апельсиновый биттер/)) return "orange-bitter";
  if (text.match(/bitters|angostura|bitter|биттер|ангостур/)) return "bitter";
  if (text.match(/lime|лайм/)) return "citrus-lime";
  if (text.match(/lemon|лимон/)) return "citrus-lemon";
  if (text.match(/citrus|цитрус/)) return "citrus";
  if (text.match(/cola|coca cola|pepsi|кола/)) return "mixer-cola";
  if (text.match(/tonic|тоник/)) return "mixer-tonic";
  if (text.match(/soda|soda water|club soda|содовая/)) return "mixer-soda";
  if (text.match(/ginger beer|ginger ale|имбирное пиво|имбирный эль/)) return "mixer-ginger";
  if (text.match(/orange juice|апельсиновый сок/)) return "juice-orange";
  if (text.match(/cranberry juice|клюквенный сок/)) return "juice-cranberry";
  if (text.match(/pineapple juice|ананасовый сок/)) return "juice-pineapple";
  if (text.match(/tomato juice|томатный сок/)) return "juice-tomato";
  if (text.match(/juice|сок/)) return "juice";

  return null;
}

export function inventoryRole(
  item: Pick<InventoryForAI, "kind" | "name" | "category" | "description" | "aliases">,
): string | null {
  if (item.kind === "TOOL") {
    return null;
  }
  const role = ingredientRoleFromText(item.name) ?? ingredientRoleFromText(item.aliases.join(" "));
  if (role && /liqueur|^rum|^vodka|^gin|^tequila|^whiskey|^vermouth/.test(role) && item.kind !== "ALCOHOL") return null;
  return role;
}

export function buildSubstitutionHints(inventory: InventoryForAI[]) {
  const candidates = inventory
    .map((item) => ({ id: item.id, name: item.name, role: inventoryRole(item) }))
    .filter((item): item is { id: string; name: string; role: string } => Boolean(item.role));
  const hints: Array<{ originalRole: string; availableSubstitutes: string[] }> = [];

  for (const role of [...new Set(candidates.map((candidate) => candidate.role))]) {
    const names = candidates.filter((candidate) => candidate.role === role).map((candidate) => candidate.name);
    if (names.length > 0) {
      hints.push({ originalRole: role, availableSubstitutes: names });
    }
  }

  return hints.slice(0, 30);
}

export function tasteImpact(level: TasteImpact["level"], summary: string): TasteImpact {
  return { level, summary };
}

export function maxTasteImpact(impacts: TasteImpact[]): TasteImpact {
  if (impacts.length === 0) {
    return tasteImpact("NONE", "Оригинальный вкус сохраняется: замены не нужны.");
  }

  const order: Record<TasteImpact["level"], number> = { NONE: 0, LOW: 1, MEDIUM: 2, HIGH: 3 };
  return impacts.reduce((max, current) => (order[current.level] > order[max.level] ? current : max));
}

export function combinedSubstitutionImpact(substitutions: SubstitutionOption[]): TasteImpact {
  const impact = maxTasteImpact(substitutions.map((substitution) => substitution.tasteImpact));
  if (substitutions.length >= 2 && impact.level === "MEDIUM") {
    return tasteImpact(
      "HIGH",
      "Несколько заметных замен одновременно слишком сильно меняют баланс оригинального коктейля.",
    );
  }
  if (substitutions.length >= 3 && impact.level === "LOW") {
    return tasteImpact("HIGH", "Три и более замены делают результат слишком далеким от оригинального рецепта.");
  }
  if (substitutions.length >= 2 && impact.level === "LOW") {
    return tasteImpact("MEDIUM", "Несколько небольших замен вместе будут заметны во вкусе.");
  }
  return impact;
}

export function conservativeRoleCompatibility(originalRole: string | null, substituteRole: string | null): TasteImpact | null {
  if (!originalRole || !substituteRole) {
    return null;
  }
  if (originalRole === substituteRole) {
    if (
      ["juice", "syrup", "bitter", "vermouth", "citrus", "whiskey", "mixer-ginger", "rum", "tequila"].includes(
        originalRole,
      )
    )
      return null;
    if (originalRole === "coffee-liqueur")
      return tasteImpact("LOW", "Кофейная нота останется, но сладость и горчинка зависят от марки ликёра.");
    return tasteImpact("LOW", "Замена остается в той же вкусовой роли, вкус должен измениться слабо.");
  }
  const [originalFamily] = originalRole.split("-");
  const [substituteFamily] = substituteRole.split("-");
  if (originalFamily === "beer" && substituteFamily === "beer")
    return tasteImpact("HIGH", "Светлое и тёмное пиво дают разную солодовую насыщенность. Не советую менять стиль.");
  if (["juice-lime", "juice-lemon"].includes(originalRole) && ["juice-lime", "juice-lemon"].includes(substituteRole)) {
    return tasteImpact("MEDIUM", "Другая кислотность и аромат заметно изменят баланс.");
  }
  if (originalFamily === "rum" && substituteFamily === "rum") {
    return tasteImpact("MEDIUM", "Стиль рома изменит плотность, сладость и аромат, но базовая роль сохранится.");
  }
  if (originalFamily === "vermouth" && substituteFamily === "vermouth") {
    return tasteImpact("MEDIUM", "Сухость и сладость вермута изменят баланс коктейля.");
  }
  if (originalFamily === "citrus" && substituteFamily === "citrus") {
    return tasteImpact(
      "MEDIUM",
      "Лимон и лайм дают разную кислотность и аромат; замена заметна, но обычно управляема.",
    );
  }
  if (originalFamily === "syrup" && substituteFamily === "syrup") {
    return tasteImpact("MEDIUM", "Тип сиропа изменит сладость и аромат, поэтому баланс придется корректировать.");
  }
  if (originalFamily === "mixer" && substituteFamily === "mixer") {
    return tasteImpact(
      "HIGH",
      "Газированные миксеры различаются горечью, сладостью и ароматом; это уже другой вкусовой профиль.",
    );
  }
  if (originalFamily === "juice" && substituteFamily === "juice") {
    return tasteImpact("HIGH", "Другой сок меняет основную фруктовую ноту и баланс коктейля.");
  }
  if (originalRole === "coffee-liqueur" && substituteRole === "dessert-liqueur") {
    return tasteImpact(
      "HIGH",
      "Сливочно-шоколадный ликёр уберёт ключевую кофейную горчинку. Получится другой напиток.",
    );
  }
  if (originalRole === "dessert-liqueur" && substituteRole === "coffee-liqueur") {
    return tasteImpact(
      "MEDIUM",
      "Сладкий десертный профиль станет более кофейным и горьким, но роль ликера сохраняется.",
    );
  }
  if (originalRole === "citrus" && substituteRole === "juice") {
    return tasteImpact("MEDIUM", "Кислотность станет мягче и слаще, поэтому баланс заметно изменится.");
  }
  return null;
}

function findConservativeSubstitution(
  missing: MissingIngredient,
  inventory: InventoryForAI[],
): SubstitutionOption | null {
  if (missing.kind === "TOOL") {
    return null;
  }

  const originalRole = ingredientRoleFromText(missing.name);
  const candidates = inventory
    .filter((item) => item.kind !== "TOOL" && hasSufficientInventoryAmount(missing.amount ?? "", item) !== false)
    .filter((item) => !hasMatchingInventoryItem(missing.name, [item], ["ALCOHOL", "INGREDIENT"]))
    .map((item) => ({
      item,
      impact: conservativeRoleCompatibility(originalRole, inventoryRole(item)),
    }))
    .filter((candidate): candidate is { item: InventoryForAI; impact: TasteImpact } => Boolean(candidate.impact));

  const candidate = candidates.sort((a, b) => {
    const order: Record<TasteImpact["level"], number> = { NONE: 0, LOW: 1, MEDIUM: 2, HIGH: 3 };
    return order[a.impact.level] - order[b.impact.level];
  })[0];

  if (!candidate) {
    return null;
  }

  return {
    original: missing.name,
    originalAmount: missing.amount,
    substitute: candidate.item.name,
    substituteInventoryItemId: candidate.item.id,
    note: candidate.impact.summary,
    tasteImpact: candidate.impact,
    recommended: candidate.impact.level === "LOW",
  };
}

export function substitutionCandidates(missing: MissingIngredient[], inventory: InventoryForAI[]) {
  return missing
    .filter((item) => item.reason !== "INSUFFICIENT")
    .map((item) => findConservativeSubstitution(item, inventory))
    .filter((item): item is SubstitutionOption => item !== null);
}
