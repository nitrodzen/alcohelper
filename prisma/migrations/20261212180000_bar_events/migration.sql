CREATE TABLE "BarEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "type" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "BarEvent_userId_type_key_key" ON "BarEvent"("userId", "type", "key");
CREATE INDEX "BarEvent_userId_type_createdAt_idx" ON "BarEvent"("userId", "type", "createdAt");
