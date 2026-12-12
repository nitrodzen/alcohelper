"use client";
import { useSession } from "next-auth/react";
import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Check, Clock3, Plus, Trash2, Undo2 } from "lucide-react";
import { catalog } from "@/lib/catalog";
import { shoppingIdeas } from "@/lib/bar";
import { ingredientKey } from "@/lib/inventory";
import { ratings } from "@/lib/personal";
import { useBar } from "./bar-client";

export function Personal({ shopping = false }: { shopping?: boolean }) {
  const { data: session } = useSession();
  const bar = useBar();
  const [name, setName] = useState("");
  const list = bar.entries.filter((e) => (shopping ? e.type === "buy" : e.type !== "buy"));
  const ideas = shoppingIdeas([...catalog.map((c) => c.recipe), ...bar.saved.map((s) => s.recipe)], bar.inventory);
  return (
    <section className="personal">
      <h1>{shopping ? "Покупки" : "Мой профиль"}</h1>
      {!shopping && (
        <div className="actions">
          <span>{session?.user?.email}</span>
          <Link href="/history" className="ghost-button">
            <Clock3 size={17} />
            История запросов
            <ArrowRight size={17} />
          </Link>
        </div>
      )}
      {shopping && (
        <form
          className="inline-search"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await bar.send({ type: "buy", name })) setName("");
          }}
        >
          <input
            placeholder="Добавить в покупки"
            aria-label="Название покупки"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={120}
          />
          <button className="primary-button" disabled={!name.trim() || bar.busy} aria-label="Добавить в покупки">
            <Plus />
          </button>
        </form>
      )}
      {bar.error && (
        <p role="alert" className="form-error">
          {bar.error}
        </p>
      )}
      {!shopping && <h2>Вкус и приготовления</h2>}
      {bar.ready && !list.length && (
        <p className="muted">{shopping ? "Список покупок пуст." : "Пока нет оценок и приготовленных напитков."}</p>
      )}
      {list.map((e) => (
        <div className="personal-line" key={e.id}>
          <div>
            <strong>{e.data.name}</strong>
            <small>{e.data.amount || e.data.rating || e.data.count + " порц."}</small>
            {e.data.recipe && (
              <Link className="open-drink" href={"/?repeat=" + e.id}>
                Открыть рецепт
              </Link>
            )}
          </div>
          {e.type === "rating" && (
            <select
              aria-label={"Отзыв: " + e.data.name}
              value={e.data.rating}
              disabled={bar.busy}
              onChange={(event) => bar.send({ type: "rating", recipe: e.data.recipe, rating: event.target.value })}
            >
              {ratings.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          )}
          {e.type === "pour" && (
            <button
              className="icon-action"
              disabled={bar.busy}
              title="Отменить приготовление и списание"
              aria-label="Отменить приготовление и списание"
              onClick={() => bar.send({ type: "undo", id: e.id })}
            >
              <Undo2 size={18} />
            </button>
          )}
          <button
            className="icon-action"
            disabled={bar.busy}
            title={shopping ? "Куплено" : "Удалить из памяти"}
            aria-label={shopping ? "Куплено" : "Удалить из памяти"}
            onClick={() => {
              if (e.type !== "pour" || confirm("Удалить запись без возврата остатков?"))
                void bar.send({ type: "remove", id: e.id });
            }}
          >
            {shopping ? <Check size={18} /> : <Trash2 size={18} />}
          </button>
        </div>
      ))}
      {shopping && bar.ready && (
        <>
          <h2>До рецепта одна покупка</h2>
          {!ideas.length && <p className="muted">В каталоге и избранном пока нет таких рецептов.</p>}
          {ideas.map((idea) => {
            const added = list.some((i) => i.key === ingredientKey(idea.name));
            return (
              <div key={idea.name} className="personal-line">
                <div>
                  <strong>
                    {idea.name} · +{idea.titles.length}
                  </strong>
                  <small>{idea.titles.join(", ")}</small>
                </div>
                <button
                  className="icon-action"
                  title="В покупки"
                  aria-label={"В покупки: " + idea.name}
                  disabled={bar.busy || added}
                  onClick={() => bar.send({ type: "buy", name: idea.name })}
                >
                  {added ? <Check /> : <Plus />}
                </button>
              </div>
            );
          })}
        </>
      )}
    </section>
  );
}
