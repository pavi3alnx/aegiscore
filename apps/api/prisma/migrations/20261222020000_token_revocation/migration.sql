CREATE TABLE "revoked_tokens" (
 "token_hash" CHAR(64) NOT NULL,
 "expires_at" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "revoked_tokens_pkey" PRIMARY KEY ("token_hash")
);
CREATE INDEX "revoked_tokens_expires_at_idx" ON "revoked_tokens"("expires_at");
