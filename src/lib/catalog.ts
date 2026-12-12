import type { GeneratedRecipe } from "./recipe";
import { normalizeText } from "./inventory";

// Editorial snapshots checked 2026-12-12. Store a single published version per entry.
function entry(
  title: string,
  english: string,
  description: string,
  source: string,
  ingredients: [string, string, boolean?][],
  steps: string[],
  tools: string[] = [],
) {
  const iba = !source.startsWith("https:");
  const recipe: GeneratedRecipe = {
    title,
    description,
    matchType: "EXACT",
    warnings: [],
    sourceStatus: "VERIFIED",
    ingredients: [
      ...ingredients.map(([name, amount, optional = false]) => ({ name, amount, optional })),
      { name: "Лёд", amount: "По вкусу", optional: false },
    ],
    steps,
    tools: tools.map((name) => ({ name, optional: false })),
    sources: [
      {
        title: iba ? "IBA · " + english : source.includes("alcofan") ? "АлкоФан" : "Difford’s Guide",
        url: iba ? "https://iba-world.com/iba-cocktail/" + source + "/" : source,
      },
    ],
  };
  return { english, recipe };
}

export const catalog = [
  entry(
    "Чёрный русский",
    "Black Russian",
    "Короткий коктейль с кофейной горчинкой и сладким послевкусием.",
    "black-russian",
    [
      ["Водка", "50 мл"],
      ["Кофейный ликёр", "20 мл"],
    ],
    ["Наполни низкий стакан льдом.", "Влей водку и кофейный ликёр. Аккуратно перемешай."],
  ),
  entry(
    "Белый русский",
    "White Russian",
    "Сливочная версия с воздушным верхним слоем по рецепту Difford’s Guide.",
    "https://www.diffordsguide.com/cocktails/recipe/2093/white-russian",
    [
      ["Водка", "60 мл"],
      ["Кофейный ликёр", "30 мл"],
      ["Сливки", "30 мл"],
    ],
    ["Перемешай водку с ликёром в стакане со льдом.", "Слегка взбей сливки и выложи поверх напитка."],
  ),
  entry(
    "Джонни Сильверхенд",
    "Johnny Silverhand",
    "Одна из опубликованных версий коктейля из Cyberpunk 2077. Текила с агавой и апельсиновой горчинкой под шапкой тёмного пива.",
    "https://alcofan.com/alkogolnye-koktejli-iz-igry-cyberpunk-2077.html",
    [
      ["Текила бланко", "45 мл"],
      ["Сироп агавы", "5 мл"],
      ["Апельсиновый биттер", "2–3 капли"],
      ["Тёмное пиво", "10–15 мл"],
      ["Перец чили", "1 шт", true],
    ],
    [
      "Перемешай текилу, биттер и сироп со льдом.",
      "Процеди в низкий стакан со свежим льдом.",
      "Долей тёмное пиво и по желанию укрась перцем.",
    ],
  ),
  entry(
    "Куба либре",
    "Cuba Libre",
    "Лёгкий газированный лонг с ромом и свежей кислинкой.",
    "cuba-libre",
    [
      ["Белый ром", "50 мл"],
      ["Кола", "120 мл"],
      ["Сок лайма", "10 мл"],
    ],
    ["Наполни высокий стакан льдом, налей ром и сок лайма.", "Долей колу и осторожно перемешай."],
  ),
  entry(
    "Негрони",
    "Negroni",
    "Насыщенный горько-сладкий аперитив из трёх равных частей.",
    "negroni",
    [
      ["Джин", "30 мл"],
      ["Кампари", "30 мл"],
      ["Красный сладкий вермут", "30 мл"],
    ],
    ["Положи лёд в низкий стакан и влей все три компонента.", "Перемешай до охлаждения."],
  ),
  entry(
    "Американо",
    "Americano",
    "Горьковатый аперитив с вермутом и содовой.",
    "americano",
    [
      ["Кампари", "30 мл"],
      ["Красный сладкий вермут", "30 мл"],
      ["Содовая", "Немного"],
    ],
    ["Влей кампари и вермут в стакан со льдом.", "Плесни содовой и слегка перемешай."],
  ),
  entry(
    "Маргарита",
    "Margarita",
    "Кисло-сладкий сауэр с апельсиновой нотой. Нужна текила из 100% агавы.",
    "margarita",
    [
      ["Текила из 100% агавы", "50 мл"],
      ["Трипл сек", "20 мл"],
      ["Сок лайма", "15 мл"],
    ],
    ["Встряхни компоненты со льдом в шейкере.", "Процеди в предварительно охлаждённый бокал."],
    ["Шейкер"],
  ),
  entry(
    "Дайкири",
    "Daiquiri",
    "Кубинская классика со свежим лаймом и мелким сахаром.",
    "daiquiri",
    [
      ["Белый кубинский ром", "60 мл"],
      ["Сок лайма", "20 мл"],
      ["Мелкий сахар", "2 ложки"],
    ],
    ["Размешай сахар с ромом и соком лайма до растворения.", "Добавь лёд, взбей в шейкере и процеди в холодный бокал."],
    ["Шейкер"],
  ),
];

export function catalogRecipe(prompt: string) {
  const key = normalizeText(prompt)
    .replace(/^(?:коктейль|рецепт коктейля|рецепт) /, "")
    .replace(/ (?:cocktail|рецепт|коктейль)$/, "");
  return catalog.find(({ english, recipe }) => [english, recipe.title].some((name) => normalizeText(name) === key))
    ?.recipe;
}
