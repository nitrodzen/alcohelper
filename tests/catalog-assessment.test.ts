import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { heuristicNormalizeItem } from "@/lib/inventory";
import { lookupRecipe } from "@/lib/ai";

const parse = vi.hoisted(() => vi.fn());
const cache = vi.hoisted(() => ({ findUnique: vi.fn(), upsert: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { barEvent: cache } }));
vi.mock("openai", () => ({
  default: class {
    responses = { parse };
  },
}));

const bottle = (name: string) => ({
  ...heuristicNormalizeItem({ name, kind: "ALCOHOL", quantity: 100, unit: "мл" }),
  id: name,
});
const base = [bottle("Водка"), { ...bottle("Лёд"), kind: "INGREDIENT" as const, unit: "кубики" }];
const title = "Чёрный русский";
const tasteImpact = { level: "LOW", summary: "OK" };
function approved(name: string) {
  return {
    output_parsed: {
      makeability: "AVAILABLE_WITH_SUBSTITUTIONS",
      tasteImpact,
      substitutionOptions: [
        { original: "Кофейный ликёр", substituteInventoryItemId: name, recommended: true, note: "", tasteImpact },
      ],
      warnings: [],
    },
  };
}

describe("catalog taste assessment", () => {
  beforeEach(() => {
    vi.stubEnv("OPENAI_API_KEY", "local-test");
    parse.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("does not call AI for exact matches or when no replacement exists", async () => {
    expect((await lookupRecipe([...base, bottle("Kahlúa")], title)).makeability).toBe("AVAILABLE");
    expect((await lookupRecipe(base, title)).makeability).toBe("CANNOT_MAKE");
    expect(parse).not.toHaveBeenCalled();
  });

  it.each([
    ["Tia Maria", "AVAILABLE_WITH_SUBSTITUTIONS"],
    ["Шоколадный ликёр", "CANNOT_MAKE"],
  ])("uses Luna high for %s and enforces the local taste floor", async (name, expected) => {
    parse.mockResolvedValue(approved(name));
    const result = await lookupRecipe([...base, bottle(name)], title);
    expect(parse).toHaveBeenCalledTimes(1);
    expect(parse).toHaveBeenCalledWith(
      expect.objectContaining({ model: "gpt-6-luna", reasoning: { effort: "high" }, store: false }),
    );
    expect(result.makeability).toBe(expected);
    if (expected === "CANNOT_MAKE") expect(result.tasteImpact.level).toBe("HIGH");
    expect(Boolean(result.adaptedRecipe)).toBe(expected === "AVAILABLE_WITH_SUBSTITUTIONS");
  });
});

describe("private taste cache", () => {
  const bar = [...base, bottle("Tia Maria")];
  const user = { userId: "alice" };
  beforeEach(() => {
    vi.stubEnv("OPENAI_API_KEY", "local-test");
    const rows = new Map<string, unknown>();
    cache.findUnique.mockReset().mockImplementation(({ where }) => rows.get(JSON.stringify(where)));
    cache.upsert.mockReset().mockImplementation(({ where, create }) => rows.set(JSON.stringify(where), create));
    parse.mockReset().mockResolvedValue(approved("Tia Maria"));
  });
  afterEach(() => vi.unstubAllEnvs());

  it("shares parallel calls and reuses a saved judgment across aliases and reordered inventory", async () => {
    const [one, two] = await Promise.all([
      lookupRecipe(bar, title, user),
      lookupRecipe(bar, "Black Russian", user),
    ]);
    expect(one.makeability).toBe("AVAILABLE_WITH_SUBSTITUTIONS");
    expect(two).toEqual(one);
    const reopened = await lookupRecipe([...bar].reverse(), "коктейль черный русский", user);
    expect(reopened).toEqual(one);
    expect(cache.findUnique).toHaveBeenCalledTimes(2);
    expect(cache.upsert).toHaveBeenCalledTimes(1);
    expect(parse).toHaveBeenCalledTimes(1);
  });

  it("isolates accounts and re-evaluates changed stock or ingredients", async () => {
    await lookupRecipe(bar, title, user);
    await lookupRecipe(bar, title, { userId: "bob" });
    await lookupRecipe([...base, { ...bar[2], quantity: 75 }], title, user);
    await lookupRecipe([...base, { ...bar[2], quantity: 75, abv: 25 }], title, user);
    await lookupRecipe([...bar, bottle("Джин")], title, user);
    expect(parse).toHaveBeenCalledTimes(5);
    const exact = await lookupRecipe([...bar, bottle("Kahlúa")], title, user);
    expect(exact.makeability).toBe("AVAILABLE");
    expect(parse).toHaveBeenCalledTimes(5);
  });

  it("keeps negative answers and reapplies conservative rules on hits", async () => {
    const poor = [...base, bottle("Шоколадный ликёр")];
    parse.mockResolvedValue(approved("Шоколадный ликёр"));
    await lookupRecipe(poor, title, user);
    const hit = await lookupRecipe(poor, title, user);
    expect(hit.tasteImpact.level).toBe("HIGH");
    expect(hit.adaptedRecipe).toBeNull();
    expect(parse).toHaveBeenCalledTimes(1);
  });

  it("does not cache failed or empty answers, or lose a valid result on a database fault", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      parse.mockRejectedValueOnce(new Error("timeout")).mockResolvedValueOnce({ output_parsed: null });
      await lookupRecipe(bar, title, user);
      await lookupRecipe(bar, title, user);
      expect(cache.upsert).not.toHaveBeenCalled();
      cache.findUnique.mockRejectedValueOnce(new Error("read"));
      cache.upsert.mockRejectedValueOnce(new Error("write"));
      const fresh = await lookupRecipe(bar, title, user);
      expect(fresh.makeability).toBe("AVAILABLE_WITH_SUBSTITUTIONS");
      expect(fresh.recipe.warnings.join(" ")).not.toContain("ИИ недоступна");
      await lookupRecipe(bar, title, user);
      await lookupRecipe(bar, title, user);
      expect(parse).toHaveBeenCalledTimes(4);
    } finally {
      warn.mockRestore();
    }
  });
});
