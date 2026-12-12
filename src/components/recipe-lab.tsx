"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, ChevronRight, LoaderCircle, Search, Sparkles } from "lucide-react";
import { catalog, catalogRecipe } from "@/lib/catalog";
import { planPour } from "@/lib/bar";
import { substitutionCandidates } from "@/lib/substitutions";
import { requestJson } from "@/lib/client-api";
import type { GeneratedRecipe, RecipeGeneration, RecipeLookupResult, RecipeRequestHistory } from "@/types/app";
import { Drink, Photo } from "./drink";
import { useBar } from "./bar-client";

type Mode = "lookup" | "discover";
type PendingSearch = { title?: string; status: string; initialStatus?: string };

function SearchProgress({ search }: { search: PendingSearch }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="search-progress">
      <LoaderCircle aria-hidden="true" className="spin" size={24} />
      <div>
        {search.title && <strong>{search.title}</strong>}
        <span>{seconds === 0 && search.initialStatus ? search.initialStatus : search.status}</span>
      </div>
      <span className="elapsed" aria-hidden="true">{seconds} с</span>
    </div>
  );
}

type Choice = {
  recipe: GeneratedRecipe;
  adapted?: GeneratedRecipe | null;
  count?: number;
  model: string;
  prompt: string;
};
function choices(result: RecipeLookupResult | RecipeGeneration) {
  const meta = { model: result.model, prompt: result.requestPrompt };
  return result.mode === "lookup"
    ? [
        { recipe: result.recipe, adapted: result.adaptedRecipe, ...meta },
        ...(result.alternatives ?? []).map((recipe) => ({ recipe, ...meta })),
      ]
    : result.recipes.map((recipe) => ({ recipe, ...meta }));
}

export function RecipeLab() {
  const bar = useBar();
  const params = useSearchParams();
  const [mode, setMode] = useState<Mode>("lookup");
  const [prompts, setPrompts] = useState({ lookup: "", discover: "" });
  const [pending, setPending] = useState<PendingSearch | null>(null);
  const loading = pending !== null;
  const [message, setMessage] = useState("");
  const [results, setResults] = useState<Choice[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [focus, setFocus] = useState(false);
  const [history, setHistory] = useState<RecipeRequestHistory>();
  const restored = useRef("");
  const query = prompts[mode];
  const viewing = selected !== null ? results[selected] : null;
  const last = bar.entries.find((e) => e.type === "pour" && e.data.recipe);

  useEffect(() => {
    const id = params.get("history");
    if (!id) return;
    requestJson<{ requests: RecipeRequestHistory[] }>("/api/requests")
      .then((r) => {
        const record = r.data.requests?.find((i) => i.id === id);
        if (record) setHistory(record);
        else setMessage("Запрос не найден.");
      })
      .catch(() => setMessage("Не удалось открыть историю."));
  }, [params]);
  useEffect(() => {
    if (!bar.ready || restored.current === params.toString()) return;
    const saved = bar.saved.find((s) => s.id === params.get("saved"));
    const repeat = bar.entries.find((s) => s.id === params.get("repeat"));
    if (saved) {
      setResults([{ recipe: saved.recipe, prompt: saved.requestPrompt ?? "", model: saved.model }]);
    } else if (repeat?.data.recipe) {
      setResults([{ recipe: repeat.data.recipe, count: repeat.data.count, prompt: "", model: "personal" }]);
    } else if (history && params.get("history") === history.id) {
      const current = history.result ?? {
        recipes: history.recipes ?? [],
        requestPrompt: history.prompt,
        model: history.model,
        inventorySnapshot: history.inventorySnapshot,
        sources: history.sources,
        historyId: history.id,
      };
      if (current.mode === "lookup" && current.sourceStatus !== "VERIFIED") {
        setMessage("Источник не подтверждён. Повтори поиск.");
        return;
      }
      setMode(history.mode ?? "discover");
      setResults(choices(current));
      setPrompts((p) => ({ ...p, [history.mode ?? "discover"]: history.prompt }));
    } else return;
    restored.current = params.toString();
    setSelected(0);
    setFocus(true);
  }, [params, bar.ready, bar.entries, bar.saved, history]);

  function change(next: Mode) {
    bar.clearError();
    setMode(next);
    setMessage("");
    setResults([]);
    setSelected(null);
    setFocus(false);
  }
  async function search(value: string, kind = mode) {
    if (loading || !bar.ready) return;
    const text = value.trim();
    if (kind === "discover" && text === "Как в прошлый раз" && last?.data.recipe) {
      setMessage("");
      setResults([{ recipe: last.data.recipe, count: last.data.count, prompt: text, model: "personal" }]);
      choose(0);
      return;
    }
    const known = catalogRecipe(text);
    const target = known ? "lookup" : kind;
    setPrompts((p) => ({ ...p, [target]: text }));
    change(target);
    if (known) {
      const { missing } = planPour(known, bar.inventory);
      const substitutions = substitutionCandidates(missing, bar.inventory);
      setPending({
        title: known.title,
        initialStatus: substitutions.length ? "Проверяем сохранённую оценку замен" : undefined,
        status: substitutions.length
          ? "ИИ подбирает замены и оценивает вкус"
          : "Сверяем ингредиенты и остатки в баре",
      });
    } else {
      setPending({
        status: target === "lookup" ? "ИИ ищет рецепт и проверяет источники" : "ИИ подбирает коктейли из твоего бара",
      });
    }
    try {
      const response = await requestJson<(RecipeLookupResult | RecipeGeneration) & { error?: string; notice?: string }>(
        "/api/recipes/" + (target === "lookup" ? "lookup" : "generate"),
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: text }) },
      );
      const result = response.data;
      if (
        !response.ok ||
        (result.mode === "lookup" && result.sourceStatus !== "VERIFIED") ||
        (result.mode !== "lookup" && !result.recipes?.length)
      ) {
        setMessage(result.error ?? "Не удалось подтвердить рецепт. Попробуй ещё раз.");
        return;
      }
      if (result.notice) setMessage(result.notice);
      setResults(choices(result));
      choose(0);
    } catch {
      setMessage("Поиск прервался. Попробуй ещё раз.");
    } finally {
      setPending(null);
    }
  }
  function choose(i: number) {
    setSelected(i);
    setFocus(true);
    if (window.innerWidth <= 920) window.scrollTo({ top: 0 });
  }
  const quick =
    mode === "lookup"
      ? ["Чёрный русский", "Джонни Сильверхенд"]
      : ["Не слишком сладкое", "Длинный и свежий", ...(last ? ["Как в прошлый раз"] : [])];
  const list = results.length
    ? results
    : catalog.map(({ recipe }) => ({ recipe, model: "catalog", prompt: recipe.title }));
  return (
    <section className={"lab" + (focus ? " focused" : "")}>
      <div className="lab-controls">
        <div className="switch-version">
          <button disabled={loading} aria-pressed={mode === "lookup"} onClick={() => change("lookup")}>
            <Search size={17} />
            Найти рецепт
          </button>
          <button disabled={loading} aria-pressed={mode === "discover"} onClick={() => change("discover")}>
            <Sparkles size={17} />
            Что можно собрать
          </button>
        </div>
        <form
          className="inline-search"
          onSubmit={(e) => {
            e.preventDefault();
            void search(query);
          }}
        >
          <input
            type="search"
            aria-label={mode === "lookup" ? "Название коктейля" : "Пожелания"}
            placeholder={mode === "lookup" ? "Например, Негрони" : "Пожелания к напитку"}
            maxLength={1200}
            value={query}
            disabled={loading}
            onChange={(e) => setPrompts({ ...prompts, [mode]: e.target.value })}
          />
          <button className="primary-button" disabled={loading || !bar.ready || (mode === "lookup" && !query.trim())}>
            {mode === "lookup" ? "Найти" : "Подобрать"}
          </button>
        </form>
        {!results.length && (
          <div className="examples">
            {quick.map((q) => (
              <button key={q} disabled={loading || !bar.ready} onClick={() => search(q)}>
                {q}
              </button>
            ))}
          </div>
        )}
      </div>
      <div role="status" className={loading ? "search-status" : undefined}>
        {pending && <SearchProgress search={pending} />}
        {(message || bar.error) && <p className="form-error">{message || bar.error}</p>}
      </div>
      {!focus && !results.length && last?.data.recipe && (
        <button
          className="repeat"
          disabled={loading}
          onClick={() => {
            setResults([{ recipe: last.data.recipe!, count: last.data.count, prompt: "", model: "personal" }]);
            choose(0);
          }}
        >
          Повторить · {last.data.name} <ChevronRight size={17} />
        </button>
      )}
      {bar.ready && (
        <div className={"lab-content" + (results.length ? " has-results" : "")} aria-busy={loading}>
          <div className="drink-list">
            <h2>
              {results.length
                ? mode === "lookup"
                  ? "Результат поиска"
                  : "Из твоего бара"
                : mode === "lookup"
                  ? "Проверенные рецепты"
                  : "Из каталога"}
            </h2>
            <div className="drink-options">
              {list.map(({ recipe }, i) => {
                const plan = planPour(recipe, bar.inventory);
                if (mode === "discover" && !results.length && !plan.ready) return null;
                return (
                  <div key={i}>
                    {i === 1 && results.length > 1 && mode === "lookup" && <h3>Есть в баре</h3>}
                    <button
                      disabled={loading}
                      className="drink-option"
                      aria-busy={pending?.title === recipe.title}
                      aria-pressed={i === selected}
                      onClick={() => (results.length ? choose(i) : search(recipe.title, "lookup"))}
                    >
                      <Photo title={recipe.title} />
                      <span>
                        <strong>{recipe.title}</strong>
                        <small className={plan.ready ? "available-text" : ""}>
                          {plan.ready
                            ? recipe.matchType === "SUBSTITUTION"
                              ? "С заменой"
                              : "Есть в баре"
                            : results[i]?.adapted
                              ? "С заменой"
                              : "Не хватает: " + (plan.missing.length + plan.blocking.length)}
                        </small>
                      </span>
                      <ChevronRight size={17} />
                    </button>
                  </div>
                );
              })}
            </div>
            {!results.length &&
              mode === "discover" &&
              !catalog.some((c) => planPour(c.recipe, bar.inventory).ready) && (
                <p className="muted">
                  Пока нет совпадений в каталоге. Подбери другие напитки или добавь ингредиенты в бар.
                </p>
              )}
          </div>
          {viewing && (
            <div className="detail">
              <button
                className="back-list"
                onClick={() => {
                  if (results.length === 1) change(mode);
                  else setFocus(false);
                }}
              >
                <ArrowLeft size={17} />
                {results.length > 1 ? "К результатам" : "К поиску"}
              </button>
              <Drink
                key={selected}
                original={viewing.recipe}
                adapted={viewing.adapted}
                model={viewing.model}
                prompt={viewing.prompt}
                initialCount={viewing.count}
                bar={bar}
              />
              {results.length > 1 && (
                <div className="other-drinks">
                  <h3>{mode === "lookup" && selected === 0 ? "Что можно собрать вместо" : "Другие результаты"}</h3>
                  {results.map(
                    (c, i) =>
                      i !== selected && (
                        <button key={i} onClick={() => choose(i)}>
                          {c.recipe.title}
                          <ChevronRight size={16} />
                        </button>
                      ),
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
