import { runPriceCheck } from "./checker.js";
import { processUpdates } from "./commands.js";
import { loadConfig } from "./config.js";
import {
  loadProducts,
  loadState,
  saveProducts,
  saveState,
} from "./storage.js";
import { TelegramClient } from "./telegram.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const telegram = new TelegramClient(config.telegramBotToken);

  let products = await loadProducts(config.productsPath);
  const state = await loadState(config.statePath);

  console.log(
    `[bot] Bắt đầu phiên kiểm tra. Sản phẩm: ${products.length}, lastUpdateId: ${state.lastUpdateId}`
  );

  // 1. Fetch and process new Telegram commands
  const { updates, nextLastUpdateId } = await telegram.fetchUpdates(
    state.lastUpdateId
  );

  if (updates.length > 0) {
    console.log(`[telegram] Nhận được ${updates.length} update mới.`);
    const cmdResult = processUpdates(
      updates,
      products,
      config.telegramChatId
    );
    products = cmdResult.products;

    for (const reply of cmdResult.replies) {
      await telegram.sendMessage(config.telegramChatId, reply);
    }
  }

  // Always advance lastUpdateId and persist before scraping so commands are never lost
  if (nextLastUpdateId !== state.lastUpdateId) {
    state.lastUpdateId = nextLastUpdateId;
  }
  await saveProducts(config.productsPath, products);
  await saveState(config.statePath, state);

  // 2. Scrape prices with Playwright & notify
  await runPriceCheck({
    productsPath: config.productsPath,
    chatId: config.telegramChatId,
    sendMessage: (chatId, htmlText) => telegram.sendMessage(chatId, htmlText),
  });
}

main().catch((error) => {
  console.error("[bot] Lỗi nghiêm trọng:", error);
  process.exitCode = 1;
});
