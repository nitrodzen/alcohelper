import { createHash } from "node:crypto";
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { authOptions, getSessionUserId } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { ingredientKey } from "@/lib/inventory";
import { generatedRecipeSchema } from "@/lib/recipe";
import { planPour } from "@/lib/bar";
import { ratings, versionKey } from "@/lib/personal";

const change = z.object({
  id: z.string(),
  name: z.string(),
  before: z.number(),
  after: z.number(),
  unit: z.string(),
  version: z.string(),
});
const action = z.discriminatedUnion("type", [
  z.object({ type: z.literal("buy"), name: z.string().trim().min(1).max(120), amount: z.string().max(80).optional() }),
  z.object({ type: z.literal("rating"), recipe: generatedRecipeSchema, rating: z.enum(ratings) }),
  z.object({
    type: z.literal("pour"),
    key: z.string().uuid(),
    recipe: generatedRecipeSchema,
    count: z.number().int().min(1).max(12),
    debits: z.array(change).max(100),
  }),
  z.object({ type: z.literal("remove"), id: z.string().max(100) }),
  z.object({ type: z.literal("undo"), id: z.string().max(100) }),
]);

export async function GET() {
  const userId = getSessionUserId(await getServerSession(authOptions));
  if (!userId) return NextResponse.json({ error: "Нужна авторизация." }, { status: 401 });
  const entries = await prisma.barEvent.findMany({
    where: { userId, type: { in: ["buy", "rating", "pour"] } },
    orderBy: { createdAt: "desc" },
    select: { id: true, key: true, type: true, data: true },
  });
  return NextResponse.json({ entries }, { headers: { "Cache-Control": "no-store" } });
}

class Conflict extends Error {}

export async function POST(request: Request) {
  const userId = getSessionUserId(await getServerSession(authOptions));
  if (!userId) return NextResponse.json({ error: "Нужна авторизация." }, { status: 401 });
  if (!checkRateLimit("bar:" + userId, 240))
    return NextResponse.json({ error: "Слишком частые изменения." }, { status: 429 });
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return NextResponse.json({ error: "Нужен JSON." }, { status: 415 });
  const parsed = action.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Проверь данные." }, { status: 400 });
  const a = parsed.data;
  try {
    const entry = await prisma.$transaction(
      async (tx) => {
        if (a.type === "remove") {
          await tx.barEvent.deleteMany({ where: { userId, id: a.id, type: { in: ["buy", "rating", "pour"] } } });
          return null;
        }
        if (a.type === "buy" || a.type === "rating") {
          const key =
            a.type === "buy" ? ingredientKey(a.name) : createHash("sha256").update(versionKey(a.recipe)).digest("hex");
          if (!key) throw new Conflict();
          const data =
            a.type === "buy"
              ? { name: a.name, amount: a.amount }
              : { name: a.recipe.title, recipe: a.recipe, rating: a.rating };
          return tx.barEvent.upsert({
            where: { userId_type_key: { userId, type: a.type, key } },
            create: { userId, type: a.type, key, data },
            update: { data, createdAt: new Date() },
          });
        }
        if (a.type === "undo") {
          const event = await tx.barEvent.findFirst({ where: { userId, id: a.id, type: "pour" } });
          if (!event) throw new Conflict();
          const { debits } = z.object({ debits: z.array(change) }).parse(event.data);
          for (const row of debits) {
            const updated = await tx.inventoryItem.updateMany({
              where: { userId, id: row.id, updatedAt: new Date(row.version), unit: row.unit, quantity: row.after },
              data: { quantity: row.before },
            });
            if (!updated.count) throw new Conflict();
          }
          await tx.barEvent.update({ where: { id: event.id }, data: { type: "undone", data: {} } });
          return null;
        }
        const previous = await tx.barEvent.findFirst({
          where: { userId, key: a.key, type: { in: ["pour", "undone"] } },
        });
        if (previous?.type === "undone") throw new Conflict();
        if (previous) return previous;
        const items = await tx.inventoryItem.findMany({
          where: { userId },
          orderBy: [{ kind: "asc" }, { name: "asc" }],
        });
        const plan = planPour(
          a.recipe,
          items.map((i) => ({
            ...i,
            updatedAt: i.updatedAt.toISOString(),
            quantity: i.quantity === null ? null : Number(i.quantity),
            abv: i.abv === null ? null : Number(i.abv),
          })),
          a.count,
        );
        if (!plan.ready || JSON.stringify(plan.debits) !== JSON.stringify(a.debits)) throw new Conflict();
        for (const row of plan.debits) {
          const updated = await tx.inventoryItem.updateMany({
            where: { userId, id: row.id, quantity: row.before, unit: row.unit, updatedAt: new Date(row.version) },
            data: { quantity: row.after },
          });
          if (!updated.count) throw new Conflict();
          const item = await tx.inventoryItem.findUniqueOrThrow({ where: { id: row.id }, select: { updatedAt: true } });
          row.version = item.updatedAt.toISOString();
        }
        return tx.barEvent.create({
          data: {
            userId,
            key: a.key,
            type: a.type,
            data: { name: a.recipe.title, recipe: a.recipe, count: a.count, debits: plan.debits },
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return NextResponse.json({ entry });
  } catch (e) {
    if (
      e instanceof Conflict ||
      (e instanceof Prisma.PrismaClientKnownRequestError && ["P2034", "P2002"].includes(e.code))
    ) {
      return NextResponse.json({ error: "Бар уже изменился. Сверь новые остатки перед повтором." }, { status: 409 });
    }
    throw e;
  }
}
