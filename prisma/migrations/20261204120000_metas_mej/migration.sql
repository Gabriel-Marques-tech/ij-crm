-- CreateTable
CREATE TABLE "meta_mej" (
    "id" TEXT NOT NULL,
    "ano" INTEGER NOT NULL,
    "nome" TEXT NOT NULL,
    "formato" TEXT NOT NULL,
    "alvo" DECIMAL(14,2),
    "fonte" TEXT,
    "atual_manual" DECIMAL(14,2),
    "ordem" INTEGER NOT NULL DEFAULT 0,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "meta_mej_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "meta_mej_ano_ordem_idx" ON "meta_mej"("ano", "ordem");
