import path from "node:path";
import dotenv from "dotenv";
import type { AppConfig } from "./types.js";

/**
 * Loads required runtime configuration from environment variables (and optional .env file).
 */
export function loadConfig(cwd: string = process.cwd()): AppConfig {
  dotenv.config({ path: path.join(cwd, ".env"), quiet: true });

  const telegramBotToken = process.env.TELEGRAM_BOT_TOKEN?.trim() ?? "";
  const telegramChatId = process.env.TELEGRAM_CHAT_ID?.trim() ?? "";

  if (!telegramBotToken) {
    throw new Error(
      "Thiếu biến môi trường TELEGRAM_BOT_TOKEN. Hãy cấu hình trong GitHub Secrets hoặc file .env."
    );
  }

  if (!telegramChatId) {
    throw new Error(
      "Thiếu biến môi trường TELEGRAM_CHAT_ID. Hãy cấu hình trong GitHub Secrets hoặc file .env."
    );
  }

  return {
    telegramBotToken,
    telegramChatId,
    productsPath: path.join(cwd, "products.json"),
    statePath: path.join(cwd, "state.json"),
  };
}
