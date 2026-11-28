-- Fix for V16: the database refuses any write that would leave a wallet negative.
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_balance_non_negative" CHECK ("balance" >= 0);
