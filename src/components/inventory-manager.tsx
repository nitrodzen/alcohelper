"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Camera, CheckCircle2, Plus, Save, Sparkles, Trash2, X } from "lucide-react";
import { ItemIcon, selectableIcons } from "@/components/icon";
import { errorMessage, requestJson } from "@/lib/client-api";
import type { InventoryItem, InventoryKind } from "@/types/app";

const units = ["мл", "л", "шт", "г", "кг", "капли", "кубики", "дольки", "ложки", "бутылка"] as const;

const kindLabels: Record<InventoryKind, string> = {
  ALCOHOL: "Алкоголь",
  INGREDIENT: "Ингредиент",
  TOOL: "Инструмент",
};

const emptyForm = {
  kind: "ALCOHOL" as InventoryKind,
  name: "",
  category: "",
  quantity: "",
  unit: "мл",
  abv: "",
  description: "",
  icon: "BottleWine",
  aliases: "",
  aiReviewed: false,
};

type InventoryForm = typeof emptyForm;

function toForm(item: InventoryItem): InventoryForm {
  return {
    kind: item.kind,
    name: item.name,
    category: item.category,
    quantity: item.quantity == null ? "" : String(item.quantity),
    unit: item.unit ?? defaultUnit(item.kind),
    abv: item.abv == null ? "" : String(item.abv),
    description: item.description,
    icon: item.icon,
    aliases: item.aliases.join(", "),
    aiReviewed: Boolean(item.aiReviewedAt),
  };
}

function toPayload(form: InventoryForm) {
  return {
    kind: form.kind,
    name: form.name,
    category: form.category || "custom",
    quantity: form.quantity === "" ? null : Number(form.quantity),
    unit: form.quantity === "" ? null : form.unit,
    abv: form.abv === "" ? null : Number(form.abv),
    description: form.description,
    icon: form.icon || "Package",
    aliases: form.aliases
      .split(",")
      .map((alias) => alias.trim())
      .filter(Boolean),
    aiReviewed: form.aiReviewed,
  };
}

function defaultIcon(kind: InventoryKind) {
  if (kind === "ALCOHOL") return "BottleWine";
  if (kind === "TOOL") return "GlassWater";
  return "Package";
}

function defaultUnit(kind: InventoryKind) {
  if (kind === "ALCOHOL") return "мл";
  if (kind === "TOOL") return "шт";
  return "г";
}

function clearAIFields(form: InventoryForm): InventoryForm {
  return {
    ...form,
    category: "",
    abv: "",
    description: "",
    aliases: "",
    aiReviewed: false,
  };
}

export function InventoryManager() {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [form, setForm] = useState<InventoryForm>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [quickInput, setQuickInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const editor = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [labels, setLabels] = useState<
    Array<{ name: string; kind: InventoryKind; ml: number | null; abv: number | null }>
  >([]);
  const [label, setLabel] = useState<number | null>(null);
  const file = useRef<HTMLInputElement>(null);
  async function recognize(image: File) {
    if (image.size > 15000000) {
      setMessage("Снимок слишком большой.");
      return;
    }
    if (!confirm("Отправить уменьшенное фото в OpenAI для распознавания этикеток?")) return;
    setSaving(true);
    setMessage("Читаю этикетки…");
    try {
      const bitmap = await createImageBitmap(image);
      const canvas = document.createElement("canvas");
      const factor = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
      canvas.width = bitmap.width * factor;
      canvas.height = bitmap.height * factor;
      canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.78));
      if (!blob || blob.size > 900000) throw new Error();
      const result = await requestJson<{ items?: typeof labels; error?: string }>("/api/inventory/photo", {
        method: "POST",
        body: blob,
      });
      setLabels(result.data.items ?? []);
      setMessage(
        result.data.items?.length
          ? "Проверь данные с этикетки перед добавлением."
          : (result.data.error ?? "Не видно этикеток."),
      );
    } catch {
      setMessage("Не удалось прочитать фото. Попробуй другой снимок.");
    } finally {
      setSaving(false);
    }
  }

  async function loadItems() {
    try {
      const response = await requestJson<{ items?: InventoryItem[]; error?: string }>(
        "/api/inventory",
        { cache: "no-store" },
        30_000,
      );
      if (!response.ok) {
        setMessage(response.data.error ?? "Не удалось загрузить инвентарь.");
        return;
      }
      setItems(response.data.items ?? []);
    } catch (error) {
      setMessage(errorMessage(error, "Не удалось загрузить инвентарь."));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadItems();
  }, []);

  const counts = useMemo(() => {
    return items.reduce(
      (acc, item) => {
        acc[item.kind] += 1;
        return acc;
      },
      { ALCOHOL: 0, INGREDIENT: 0, TOOL: 0 },
    );
  }, [items]);

  async function normalize() {
    if (!form.name.trim()) {
      setMessage("Введите название, чтобы AI понял контекст.");
      return;
    }

    setSaving(true);
    setMessage("");

    try {
      const response = await requestJson<{
        item?: Omit<InventoryItem, "id" | "aiReviewedAt">;
        aiReviewed?: boolean;
        error?: string;
      }>("/api/inventory/normalize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toPayload(form)),
      });
      if (!response.ok || !response.data.item) {
        setMessage(response.data.error ?? "Не удалось нормализовать предмет.");
        return;
      }
      setForm(
        toForm({
          id: editingId ?? "draft",
          aiReviewedAt: response.data.aiReviewed ? new Date().toISOString() : null,
          ...response.data.item,
        }),
      );
      setMessage("Предложение применено. Его можно поправить перед сохранением.");
    } catch (error) {
      setMessage(errorMessage(error, "Не удалось нормализовать предмет."));
    } finally {
      setSaving(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setMessage("");

    try {
      const response = await requestJson<{ error?: string }>(
        editingId ? `/api/inventory/${editingId}` : "/api/inventory",
        {
          method: editingId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(toPayload(form)),
        },
        30_000,
      );
      if (!response.ok) {
        setMessage(response.data.error ?? "Не удалось сохранить предмет.");
        return;
      }
      setForm(emptyForm);
      setEditingId(null);
      if (label !== null) setLabels(labels.filter((_, i) => i !== label));
      editor.current?.close();
      setQuery("");
      await loadItems();
      setMessage("Инвентарь обновлен.");
    } catch (error) {
      setMessage(errorMessage(error, "Не удалось сохранить предмет."));
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    const item = items.find((candidate) => candidate.id === id);
    if (!window.confirm(`Удалить «${item?.name ?? "эту позицию"}» из инвентаря?`)) {
      return;
    }
    try {
      const response = await requestJson<{ error?: string }>(`/api/inventory/${id}`, { method: "DELETE" }, 30_000);
      if (response.ok) {
        setItems((current) => current.filter((candidate) => candidate.id !== id));
      } else {
        setMessage(response.data.error ?? "Не удалось удалить позицию.");
      }
    } catch (error) {
      setMessage(errorMessage(error, "Не удалось удалить позицию."));
    }
  }

  async function addMany() {
    const names = quickInput
      .split(/[\n,;]+/)
      .map((name) => name.trim())
      .filter(Boolean);
    if (!names.length) {
      setMessage("Введите хотя бы одно название.");
      return;
    }
    setSaving(true);
    setMessage("");
    try {
      const response = await requestJson<{ createdCount?: number; skippedCount?: number; error?: string }>(
        "/api/inventory/bulk",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ names }),
        },
        30_000,
      );
      if (!response.ok) {
        setMessage(response.data.error ?? "Не удалось добавить список.");
        return;
      }
      setQuickInput("");
      editor.current?.close();
      setQuery("");
      await loadItems();
      setMessage(
        `Добавлено: ${response.data.createdCount ?? 0}${response.data.skippedCount ? `, уже были: ${response.data.skippedCount}` : ""}.`,
      );
    } catch (error) {
      setMessage(errorMessage(error, "Не удалось добавить список."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="stock">
      <dialog
        ref={editor}
        className="sheet"
        aria-label="Предмет бара"
        onClose={() => {
          setLabel(null);
          setForm(emptyForm);
          setEditingId(null);
        }}
      >
        <div className="actions">
          <h2>{editingId ? "Правка" : "Новая позиция"}</h2>
          <button className="icon-action end" aria-label="Закрыть" onClick={() => editor.current?.close()}>
            <X />
          </button>
        </div>
        {label !== null && labels[label] && (
          <small>
            На этикетке: {labels[label].ml ?? "?"} мл · {labels[label].abv ?? "?"}%
          </small>
        )}
        {!editingId && label === null && (
          <details>
            <summary>Добавить списком</summary>
            <div className="quick-add-panel">
              <label>
                Добавить несколько позиций
                <textarea
                  value={quickInput}
                  onChange={(event) => setQuickInput(event.target.value)}
                  rows={2}
                  placeholder="Водка, джин, лайм, тоник"
                  maxLength={1800}
                />
              </label>
              <button
                className="secondary-button"
                type="button"
                onClick={addMany}
                disabled={saving || !quickInput.trim()}
              >
                <Plus size={18} />
                Добавить список
              </button>
            </div>
          </details>
        )}
        <form className="inventory-form" onSubmit={save}>
          <div className="kind-switch" aria-label="Тип предмета">
            {(Object.keys(kindLabels) as InventoryKind[]).map((kind) => (
              <button
                key={kind}
                type="button"
                className={form.kind === kind ? "kind-option selected" : "kind-option"}
                onClick={() =>
                  setForm((current) =>
                    clearAIFields({
                      ...current,
                      kind,
                      icon: defaultIcon(kind),
                      unit: defaultUnit(kind),
                    }),
                  )
                }
              >
                {kindLabels[kind]}
              </button>
            ))}
          </div>
          <div className="form-grid">
            <label>
              Название
              <input
                value={form.name}
                onChange={(event) => setForm(clearAIFields({ ...form, name: event.target.value }))}
                required
                maxLength={120}
              />
            </label>
            <label>
              Остаток, необязательно
              <input
                value={form.quantity}
                onChange={(event) => setForm({ ...form, quantity: event.target.value })}
                type="number"
                min="0"
                step="0.01"
                placeholder="Не отслеживать"
              />
            </label>
            <label>
              Ед.
              <select
                value={form.unit || defaultUnit(form.kind)}
                onChange={(event) => setForm({ ...form, unit: event.target.value })}
                required={form.quantity !== ""}
                disabled={form.quantity === ""}
              >
                {units.map((unit) => (
                  <option key={unit} value={unit}>
                    {unit}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <details className="optional-fields">
            <summary>Необязательно, может заполнить AI</summary>
            <div className="form-grid">
              <label>
                Категория
                <input
                  value={form.category}
                  onChange={(event) => setForm({ ...form, category: event.target.value, aiReviewed: false })}
                  placeholder="AI заполнит сам"
                  maxLength={80}
                />
              </label>
              <label>
                ABV %
                <input
                  value={form.abv}
                  onChange={(event) => setForm({ ...form, abv: event.target.value, aiReviewed: false })}
                  type="number"
                  min="0"
                  max="96"
                  step="0.1"
                  disabled={form.kind !== "ALCOHOL"}
                />
              </label>
              <label>
                Алиасы через запятую
                <input
                  value={form.aliases}
                  onChange={(event) => setForm({ ...form, aliases: event.target.value, aiReviewed: false })}
                  placeholder="lime, лайм, green lemon"
                />
              </label>
            </div>
            <label>
              Описание
              <textarea
                value={form.description}
                onChange={(event) => setForm({ ...form, description: event.target.value, aiReviewed: false })}
                rows={4}
                maxLength={1200}
              />
            </label>
            <div className="icon-picker" aria-label="Выбор иконки">
              {selectableIcons.map((icon) => (
                <button
                  key={icon}
                  type="button"
                  className={form.icon === icon ? "selected" : ""}
                  title={icon}
                  onClick={() => setForm({ ...form, icon, aiReviewed: false })}
                >
                  <ItemIcon name={icon} />
                </button>
              ))}
            </div>
          </details>
          {message ? (
            <div
              className={message.startsWith("Не") || message.startsWith("Введите") ? "form-error" : "form-note"}
              aria-live="polite"
            >
              {message}
            </div>
          ) : null}
          <div className="button-row">
            <button className="secondary-button" type="button" onClick={normalize} disabled={saving}>
              <Sparkles size={18} />
              AI заполнить
            </button>
            {editingId ? (
              <button
                className="ghost-button"
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setForm(emptyForm);
                }}
              >
                <X size={18} />
                Сбросить
              </button>
            ) : null}
            <button className="primary-button" type="submit" disabled={saving}>
              {editingId ? <Save size={18} /> : <Plus size={18} />}
              {saving ? "Сохраняю..." : editingId ? "Сохранить" : "Добавить"}
            </button>
          </div>
        </form>
      </dialog>
      <section>
        <div className="actions">
          <h1>Мой бар</h1>
          <input
            ref={file}
            type="file"
            accept="image/*"
            hidden
            onChange={(event) => {
              const image = event.target.files?.[0];
              event.target.value = "";
              if (image) void recognize(image);
            }}
          />
          <button
            title="Добавить по фото"
            aria-label="Добавить по фото"
            className="icon-action end"
            disabled={saving}
            onClick={() => file.current?.click()}
          >
            <Camera size={19} />
          </button>
          <button
            className="primary-button"
            disabled={saving}
            onClick={() => {
              setMessage("");
              editor.current?.showModal();
            }}
          >
            <Plus size={18} />
            Добавить
          </button>
        </div>
        <p className="muted">
          Алкоголь · {counts.ALCOHOL} &nbsp; Ингредиенты · {counts.INGREDIENT} &nbsp; Инструменты · {counts.TOOL}
        </p>
        <input
          type="search"
          placeholder="Поиск по бару"
          aria-label="Поиск по бару"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {message && <p role="status">{message}</p>}
        {labels.map((l, i) => (
          <button
            key={i}
            className="ghost-button"
            onClick={() => {
              setForm({
                ...emptyForm,
                name: l.name,
                abv: l.abv?.toString() ?? "",
                kind: l.kind,
                icon: defaultIcon(l.kind),
              });
              setLabel(i);
              setMessage("");
              editor.current?.showModal();
            }}
          >
            {l.name} <Plus size={17} />
          </button>
        ))}
        {loading ? <p className="muted">Загружаю...</p> : null}
        {!loading && items.length === 0 ? (
          <p className="muted">Пока пусто. Добавьте пару бутылок, миксеры и хотя бы один инструмент.</p>
        ) : null}
        <div className="item-list">
          {items
            .filter((item) =>
              [item.name, ...item.aliases, item.category].join(" ").toLowerCase().includes(query.trim().toLowerCase()),
            )
            .map((item) => (
              <article key={item.id} className="item-card">
                <button
                  className="item-main"
                  type="button"
                  onClick={() => {
                    setMessage("");
                    editor.current?.showModal();
                    setEditingId(item.id);
                    setForm(toForm(item));
                  }}
                >
                  <span className="item-icon">
                    <ItemIcon name={item.icon} />
                  </span>
                  <span>
                    <strong>{item.name}</strong>
                    <small>
                      {kindLabels[item.kind]} · {item.category}
                      {item.quantity != null ? ` · ${item.quantity} ${item.unit ?? ""}` : ""}
                    </small>
                    <small className={item.aiReviewedAt ? "review-status ok" : "review-status"}>
                      {item.aiReviewedAt ? (
                        <>
                          <CheckCircle2 size={13} /> AI проверил
                        </>
                      ) : (
                        "Вручную"
                      )}
                    </small>
                  </span>
                </button>
                <button className="icon-action danger" type="button" title="Удалить" onClick={() => remove(item.id)}>
                  <Trash2 size={18} />
                </button>
              </article>
            ))}
        </div>
      </section>
    </div>
  );
}
