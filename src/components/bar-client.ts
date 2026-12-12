"use client";
import { useCallback, useEffect, useState } from "react";
import { requestJson } from "@/lib/client-api";
import type { BarEntry } from "@/lib/personal";
import type { InventoryItem, SavedRecipe } from "@/types/app";

export function useBar() {
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [saved, setSaved] = useState<SavedRecipe[]>([]);
  const [entries, setEntries] = useState<BarEntry[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    try {
      const [items, recipes, events] = await Promise.all([
        requestJson<{ items: InventoryItem[] }>("/api/inventory"),
        requestJson<{ recipes: SavedRecipe[] }>("/api/recipes"),
        requestJson<{ entries: BarEntry[] }>("/api/bar"),
      ]);
      if (!items.ok || !recipes.ok || !events.ok) throw new Error();
      setInventory(items.data.items);
      setSaved(recipes.data.recipes);
      setEntries(events.data.entries);
      setReady(true);
    } catch {
      setError("Не удалось обновить бар. Перезагрузи страницу.");
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  async function send(body: unknown, url = "/api/bar") {
    if (busy) return false;
    setError("");
    setBusy(true);
    try {
      const result = await requestJson<{ error?: string }>(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!result.ok) {
        setError(result.data.error ?? "Не удалось сохранить изменения.");
        if (result.status === 409) await refresh();
        return false;
      }
      await refresh();
      return true;
    } catch {
      setError("Связь прервалась. Обнови бар перед повтором.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { inventory, saved, entries, ready, busy, error, send, clearError: () => setError("") };
}
export type Bar = ReturnType<typeof useBar>;
