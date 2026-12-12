"use client";
import { useState } from "react";
import { Bookmark, BookmarkCheck, Check, ExternalLink, Martini, Minus, Plus, ShoppingBag, Play } from "lucide-react";
import { planPour } from "@/lib/bar";
import { ingredientKey } from "@/lib/inventory";
import { versionKey } from "@/lib/personal";
import type { GeneratedRecipe } from "@/types/app";
import type { Bar } from "./bar-client";
import { Cook } from "./cook";

const photos: Record<string, [string, string, number]> = {
  "Чёрный русский": ["Black_Russian", "Will Shenton", 3],
  "Белый русский": ["White_Russian", "Morten", 3],
  "Куба либре": ["Cuba_Libre", "Martin Belam", 2],
  Негрони: ["Negroni", "Chris Palmer", 2],
  Американо: ["Martini_Americano", "Cher37", 4],
  Маргарита: ["Klassiche_Margarita", "Cocktailmarler", 3],
  Дайкири: ["Classic_Daiquiri_in_Cocktail_Glass", "Will Shenton", 3],
};

export function Photo({ title }: { title: string }) {
  const photo = photos[title];
  return photo ? (
    <img alt="" className="drink-photo" src={"/drinks/" + photo[0] + ".jpg"} />
  ) : (
    <span className="drink-photo">
      <Martini size={23} />
    </span>
  );
}

export function Drink({
  original,
  adapted,
  bar,
  model,
  prompt,
  initialCount = 1,
}: {
  original: GeneratedRecipe;
  adapted?: GeneratedRecipe | null;
  bar: Bar;
  model: string;
  prompt: string;
  initialCount?: number;
}) {
  const [variant, setVariant] = useState(false);
  const [count, setCount] = useState(initialCount);
  const [cook, setCook] = useState(false);
  const recipe = variant && adapted ? adapted : original;
  const plan = planPour(recipe, bar.inventory, count);
  const saved = bar.saved.some((s) => versionKey(s.recipe) === versionKey(recipe));
  const photo = photos[recipe.title];
  const gaps = [...plan.missing, ...plan.blocking];
  const changed = recipe.matchType === "SUBSTITUTION";
  const issue =
    recipe.tasteImpact?.level === "MEDIUM"
      ? "Авторская вариация"
      : recipe.makeability === "NOT_RECOMMENDED"
        ? "Не рекомендую замену"
        : "Не хватает в баре";
  const statuses = plan.ready
    ? changed
      ? "С близкой заменой"
      : plan.unchecked.length
        ? "Все ингредиенты есть"
        : "Можно приготовить"
    : issue;
  const subs = recipe.substitutionOptions ?? [];
  const shopping = bar.entries.filter((e) => e.type === "buy");
  const few = count > 1 && !plan.ready && planPour(recipe, bar.inventory, 1).ready;
  return (
    <article className="drink">
      <div className="actions drink-heading">
        <Photo title={recipe.title} />
        <div>
          <h2>{recipe.title}</h2>
          <small>
            {recipe.sources?.[0]?.title || "Рецепт"} {changed ? "· с заменой" : ""}
          </small>
        </div>
        <button
          className="icon-action end"
          disabled={bar.busy || saved}
          aria-label={saved ? "Сохранено" : "Сохранить рецепт"}
          title={saved ? "Сохранено" : "Сохранить рецепт"}
          onClick={() =>
            bar.send({ recipe, model, inventorySnapshot: bar.inventory, requestPrompt: prompt }, "/api/recipes")
          }
        >
          {saved ? <BookmarkCheck /> : <Bookmark />}
        </button>
      </div>
      <p>{recipe.description}</p>
      {adapted && (
        <div className="actions switch-version">
          <button aria-pressed={!variant} onClick={() => setVariant(false)}>
            Оригинал
          </button>
          <button aria-pressed={variant} onClick={() => setVariant(true)}>
            С заменой
          </button>
        </div>
      )}
      <div className="actions serve">
        <strong className={plan.ready ? "available-text" : "short-text"} aria-live="polite">
          {statuses}
        </strong>
        <div className="actions portions">
          <button
            className="icon-action"
            aria-label="На порцию меньше"
            disabled={count === 1}
            onClick={() => setCount(count - 1)}
          >
            <Minus size={17} />
          </button>
          <b>
            {count} {count === 1 ? "порция" : count < 5 ? "порции" : "порций"}
          </b>
          <button
            className="icon-action"
            aria-label="На порцию больше"
            disabled={count === 12}
            onClick={() => setCount(count + 1)}
          >
            <Plus size={17} />
          </button>
        </div>
      </div>
      <div className="dose-list">
        {plan.rows.map((i, k) => (
          <div key={k} className="dose">
            <span>
              {i.name}
              {i.optional ? (
                <small>По желанию</small>
              ) : i.short ? (
                <small className="short-text">Не хватает: {i.deficit}</small>
              ) : i.uncertain && /\d/.test(i.amount) ? (
                <small>Уточни остаток</small>
              ) : i.used.length && i.used.join(", ") !== i.name ? (
                <small>{i.used.join(", ")}</small>
              ) : null}
            </span>
            <b>{i.amount}</b>
            {i.short ? (
              <Minus size={18} className="short-text" />
            ) : i.optional || i.uncertain ? (
              <span />
            ) : (
              <Check size={18} className="available-text" />
            )}
          </div>
        ))}
      </div>
      {!!recipe.tools.length && <small>Инструменты: {recipe.tools.map((t) => t.name).join(", ")}</small>}
      {plan.ready && (
        <button
          className="primary-button"
          onClick={() => {
            bar.clearError();
            setCook(true);
          }}
        >
          <Play size={17} />
          Готовить по шагам
        </button>
      )}
      {few && (
        <button className="secondary-button" onClick={() => setCount(1)}>
          Хватает на одну порцию
        </button>
      )}
      {!!gaps.length && (
        <div className="gap-list">
          <h3>Что докупить</h3>
          {gaps.map((g, i) => {
            const added = shopping.find((e) => e.key === ingredientKey(g.name));
            const amount = "amount" in g ? g.amount : undefined;
            return (
              <div className="dose" key={i}>
                <span>{g.name}</span>
                <b>{amount}</b>
                <button
                  className="icon-action"
                  title={added ? "Убрать из покупок" : "В покупки"}
                  aria-label={(added ? "Убрать из покупок: " : "В покупки: ") + g.name}
                  disabled={bar.busy}
                  onClick={() =>
                    bar.send(added ? { type: "remove", id: added.id } : { type: "buy", name: g.name, amount })
                  }
                >
                  {added ? <Check size={18} /> : <ShoppingBag size={18} />}
                </button>
              </div>
            );
          })}
        </div>
      )}
      {(!!subs.length || !!gaps.length) && (
        <div className="taste">
          <h3>Замены и вкус</h3>
          {subs.map((s, i) => (
            <p key={i}>
              <strong>
                {s.original} → {s.substitute}{" "}
                {plan.rows.find((i) => i.name === (changed ? s.substitute : s.original))?.amount}
              </strong>{" "}
              ·{" "}
              {s.recommended && s.tasteImpact.level === "LOW"
                ? "Близкая замена"
                : s.tasteImpact.level === "MEDIUM"
                  ? "Другая вариация"
                  : "Не рекомендую"}
              . {s.note || s.tasteImpact.summary}
            </p>
          ))}
          {!subs.length && <p>Подходящей замены в баре нет.</p>}
        </div>
      )}
      <details>
        <summary>Приготовление и источники</summary>
        <ol>
          {recipe.steps.map((step, i) => (
            <li key={i}>{step}</li>
          ))}
        </ol>
        {recipe.warnings.map((w, i) => (
          <p className="muted" key={i}>
            {w}
          </p>
        ))}
        {recipe.sources
          ?.filter((s) => /^https?:\/\//i.test(s.url))
          .map((s) => (
            <a key={s.url} className="open-drink" href={s.url} target="_blank" rel="noreferrer">
              {s.title || s.url.split("/")[2]} <ExternalLink size={14} />
            </a>
          ))}
        {photo && (
          <small>
            Фото:{" "}
            <a href={"https://commons.wikimedia.org/wiki/File:" + photo[0] + ".jpg"} target="_blank" rel="noreferrer">
              {photo[1]}
            </a>{" "}
            ·{" "}
            <a href={"https://creativecommons.org/licenses/by-sa/" + photo[2] + ".0/"} target="_blank" rel="noreferrer">
              CC BY-SA {photo[2]}.0
            </a>
          </small>
        )}
      </details>
      {cook && <Cook recipe={recipe} count={count} bar={bar} close={() => setCook(false)} />}
    </article>
  );
}
