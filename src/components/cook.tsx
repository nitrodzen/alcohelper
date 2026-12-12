"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Pause, Play, RotateCcw, Sun, Timer, X } from "lucide-react";
import { planPour } from "@/lib/bar";
import { ratings, versionKey } from "@/lib/personal";
import type { GeneratedRecipe } from "@/types/app";
import type { Bar } from "./bar-client";

function Stopwatch() {
  const [start, setStart] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!start) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [start]);
  const seconds = Math.floor((elapsed + (start ? now - start : 0)) / 1000);
  return (
    <div className="actions timer">
      <Timer size={18} />
      <strong>
        {String(Math.floor(seconds / 60)).padStart(2, "0")}:{String(seconds % 60).padStart(2, "0")}
      </strong>
      <button
        className="icon-action"
        aria-label={start ? "Пауза" : "Запустить таймер"}
        onClick={() => {
          if (start) {
            setElapsed(elapsed + Date.now() - start);
            setStart(0);
          } else {
            const t = Date.now();
            setNow(t);
            setStart(t);
          }
        }}
      >
        {start ? <Pause size={18} /> : <Play size={18} />}
      </button>
      <button
        className="icon-action"
        aria-label="Сбросить таймер"
        onClick={() => {
          setElapsed(0);
          setStart(0);
        }}
      >
        <RotateCcw size={18} />
      </button>
    </div>
  );
}

export function Cook({
  recipe,
  count,
  bar,
  close,
}: {
  recipe: GeneratedRecipe;
  count: number;
  bar: Bar;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState(0);
  const [key] = useState(() => crypto.randomUUID());
  const [done, setDone] = useState(false);
  const [awake, setAwake] = useState(false);
  const plan = planPour(recipe, bar.inventory, count);
  const finished = step === recipe.steps.length;
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => {
    if (!awake) return;
    let active = true;
    let lock: WakeLockSentinel | undefined;
    async function acquire() {
      if (document.hidden) return;
      try {
        const result = await navigator.wakeLock.request("screen");
        if (active) lock = result;
        else await result.release();
      } catch {
        setAwake(false);
      }
    }
    void acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", acquire);
      void lock?.release();
    };
  }, [awake]);
  const rating = bar.entries.find(
    (e) => e.type === "rating" && e.data.recipe && versionKey(e.data.recipe) === versionKey(recipe),
  )?.data.rating;
  return (
    <dialog className="sheet cook" ref={dialog} onCancel={close} aria-label="Приготовление">
      <div className="actions">
        <strong>
          {recipe.title} · {count} порц.
        </strong>
        <button className="icon-action end" aria-label="Закрыть" onClick={close}>
          <X size={20} />
        </button>
      </div>
      {bar.error && (
        <p className="form-error" role="alert">
          {bar.error}
        </p>
      )}
      {done ? (
        <>
          <h2>Как тебе напиток?</h2>
          <div className="actions">
            {ratings.map((r) => (
              <button
                key={r}
                className={rating === r ? "primary-button" : "ghost-button"}
                aria-pressed={rating === r}
                disabled={bar.busy}
                onClick={() => bar.send({ type: "rating", recipe, rating: r })}
              >
                {r}
              </button>
            ))}
          </div>
          <div className="actions">
            <button
              className="ghost-button"
              disabled={bar.busy}
              onClick={async () => {
                const event = bar.entries.find((e) => e.key === key && e.type === "pour");
                if (event && (await bar.send({ type: "undo", id: event.id }))) close();
              }}
            >
              <RotateCcw size={17} />
              Отменить списание
            </button>
            <button className="primary-button" onClick={close}>
              Готово
            </button>
          </div>
        </>
      ) : finished ? (
        <>
          <h2>Проверить списание</h2>
          {plan.debits.map((d) => (
            <div key={d.id} className="dose">
              <span>{d.name}</span>
              <b>
                {d.before} → {d.after} {d.unit}
              </b>
            </div>
          ))}
          {!!plan.unchecked.length && <p className="muted">Без списания: {plan.unchecked.join(", ")}.</p>}
          <div className="actions">
            <button className="icon-action" aria-label="Назад" onClick={() => setStep(step - 1)}>
              <ArrowLeft />
            </button>
            <button
              className="primary-button"
              disabled={bar.busy || !plan.ready}
              onClick={async () => {
                if (await bar.send({ type: "pour", recipe, count, key, debits: plan.debits })) setDone(true);
              }}
            >
              <Check size={18} />
              {plan.debits.length ? "Подтвердить списание" : "Запомнить приготовление"}
            </button>
          </div>
        </>
      ) : (
        <>
          <small>
            Шаг {step + 1} из {recipe.steps.length}
          </small>
          <h2 aria-live="polite">{recipe.steps[step]}</h2>
          <div>
            {plan.rows.map((i, k) => (
              <div className="dose" key={k}>
                <span>
                  {i.name}
                  {i.optional ? " · по желанию" : ""}
                </span>
                <b>{i.amount}</b>
              </div>
            ))}
          </div>
          <div className="actions">
            <Stopwatch />
            {"wakeLock" in navigator && (
              <button
                className="icon-action end"
                title="Не гасить экран"
                aria-label="Не гасить экран"
                aria-pressed={awake}
                onClick={() => setAwake(!awake)}
              >
                <Sun size={19} />
              </button>
            )}
          </div>
          <div className="actions">
            <button className="icon-action" aria-label="Назад" disabled={!step} onClick={() => setStep(step - 1)}>
              <ArrowLeft />
            </button>
            <button className="primary-button" onClick={() => setStep(step + 1)}>
              {step + 1 === recipe.steps.length ? "Приготовил" : "Дальше"}
              <ArrowRight size={18} />
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
