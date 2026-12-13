import { processUpdates } from "./commands.js";
import { loadConfig } from "./config.js";
import {
  escapeHtml,
  formatCaptchaAlert,
  formatPriceAlert,
  formatProductLabel,
} from "./format.js";
import { checkProductPrices } from "./scraper.js";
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

  if (products.length === 0) {
    console.log("[bot] Danh sách sản phẩm trống. Kết thúc.");
    return;
  }

  // 2. Scrape prices with Playwright
  console.log(`[scraper] Đang kiểm tra giá ${products.length} sản phẩm...`);
  const scrapeResults = await checkProductPrices(products);
  const checkedAt = new Date().toISOString();

  for (const product of products) {
    const result = scrapeResults.get(product.url);
    if (!result) {
      continue;
    }

    if (result.status === "ok") {
      if (result.name && result.name.trim().length > 0) {
        product.name = result.name.trim();
      }

      const prevPrice = product.lastPrice;
      const hitTarget = result.price <= product.targetPrice;
      const dropped = prevPrice !== null && result.price < prevPrice;

      if (hitTarget || dropped) {
        const alertHtml = formatPriceAlert(
          product,
          result.price,
          prevPrice,
          hitTarget,
          dropped
        );
        await telegram.sendMessage(config.telegramChatId, alertHtml);
      }

      product.lastPrice = result.price;
      product.lowestPrice =
        product.lowestPrice === null
          ? result.price
          : Math.min(product.lowestPrice, result.price);
      product.lastCheckedAt = checkedAt;

      console.log(
        `[scraper] OK: ${product.name ?? product.url} -> ${result.price}₫ (mục tiêu: ${product.targetPrice}₫)`
      );
    } else if (result.status === "captcha") {
      console.warn(
        `[scraper] CAPTCHA: ${product.url} — ${result.reason}`
      );
      await telegram.sendMessage(
        config.telegramChatId,
        formatCaptchaAlert(product, result.reason)
      );
    } else if (result.status === "out_of_stock") {
      if (result.name && result.name.trim().length > 0) {
        product.name = result.name.trim();
      }
      product.lastCheckedAt = checkedAt;
      console.log(
        `[scraper] Hết hàng: ${product.name ?? product.url}`
      );
    } else {
      console.error(
        `[scraper] Lỗi khi kiểm tra ${product.url}: ${result.reason}`
      );
      const label = formatProductLabel(product);
      const safeUrl = escapeHtml(product.url);
      await telegram.sendMessage(
        config.telegramChatId,
        [
          `⚠️ <b>Lỗi kiểm tra sản phẩm</b>`,
          `🛍️ <a href="${safeUrl}">${label}</a>`,
          `🔍 ${escapeHtml(result.reason)}`,
        ].join("\n")
      );
    }
  }

  // 3. Persist updated price history
  await saveProducts(config.productsPath, products);
  await saveState(config.statePath, state);
  console.log("[bot] Hoàn tất và đã lưu dữ liệu.");
}

main().catch((error) => {
  console.error("[bot] Lỗi nghiêm trọng:", error);
  process.exitCode = 1;
});
