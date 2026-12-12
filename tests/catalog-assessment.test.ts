import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { heuristicNormalizeItem } from "@/lib/inventory";
import { lookupRecipe } from "@/lib/ai";

const parse = vi.hoisted(() => vi.fn());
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
    const tasteImpact = { level: "LOW", summary: "OK" };
    parse.mockResolvedValue({
      output_parsed: {
        makeability: "AVAILABLE_WITH_SUBSTITUTIONS",
        tasteImpact,
        substitutionOptions: [
          { original: "Кофейный ликёр", substituteInventoryItemId: name, recommended: true, note: "", tasteImpact },
        ],
        warnings: [],
      },
    });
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
