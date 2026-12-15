import {
  escapeHtml,
  formatCaptchaAlert,
  formatPriceAlert,
  formatProductLabel,
} from "./format.js";
import { checkProductPrices } from "./scraper.js";
import { loadProducts, saveProducts } from "./storage.js";
import type { ScrapeResult } from "./types.js";

export interface RunPriceCheckOptions {
  productsPath: string;
  chatId: string;
  sendMessage: (chatId: string, htmlText: string) => Promise<void>;
}

export interface RunPriceCheckSummary {
  checked: number;
  alerts: number;
  captchas: number;
  errors: number;
}

/**
 * Checks prices for all tracked products, sends Telegram alerts, and persists updated history.
 * Re-loads products.json right before applying updates so concurrent /add or /remove commands
 * are never overwritten.
 */
export async function runPriceCheck({
  productsPath,
  chatId,
  sendMessage,
}: RunPriceCheckOptions): Promise<RunPriceCheckSummary> {
  const initialProducts = await loadProducts(productsPath);
  if (initialProducts.length === 0) {
    console.log("[scraper] Danh sách sản phẩm trống. Bỏ qua kiểm tra giá.");
    return { checked: 0, alerts: 0, captchas: 0, errors: 0 };
  }

  console.log(`[scraper] Đang kiểm tra giá ${initialProducts.length} sản phẩm...`);
  const scrapeResults = await checkProductPrices(initialProducts);
  const checkedAt = new Date().toISOString();

  // Re-load latest list to avoid clobbering commands received while scraping was running
  const latestProducts = await loadProducts(productsPath);
  let alerts = 0;
  let captchas = 0;
  let errors = 0;
  let checked = 0;

  for (const product of latestProducts) {
    const result: ScrapeResult | undefined = scrapeResults.get(product.url);
    if (!result) {
      continue;
    }

    checked++;

    if (result.status === "ok") {
      if (result.name && result.name.trim().length > 0) {
        product.name = result.name.trim();
      }

      const prevPrice = product.lastPrice;
      const hitTarget = result.price <= product.targetPrice;
      const dropped = prevPrice !== null && result.price < prevPrice;

      if (hitTarget || dropped) {
        alerts++;
        const alertHtml = formatPriceAlert(
          product,
          result.price,
          prevPrice,
          hitTarget,
          dropped
        );
        await sendMessage(chatId, alertHtml);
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
      captchas++;
      console.warn(`[scraper] CAPTCHA: ${product.url} — ${result.reason}`);
      await sendMessage(chatId, formatCaptchaAlert(product, result.reason));
    } else if (result.status === "out_of_stock") {
      if (result.name && result.name.trim().length > 0) {
        product.name = result.name.trim();
      }
      product.lastCheckedAt = checkedAt;
      console.log(`[scraper] Hết hàng: ${product.name ?? product.url}`);
    } else {
      errors++;
      console.error(
        `[scraper] Lỗi khi kiểm tra ${product.url}: ${result.reason}`
      );
      const label = formatProductLabel(product);
      const safeUrl = escapeHtml(product.url);
      await sendMessage(
        chatId,
        [
          `⚠️ <b>Lỗi kiểm tra sản phẩm</b>`,
          `🛍️ <a href="${safeUrl}">${label}</a>`,
          `🔍 ${escapeHtml(result.reason)}`,
        ].join("\n")
      );
    }
  }

  await saveProducts(productsPath, latestProducts);
  console.log("[scraper] Hoàn tất và đã lưu dữ liệu.");

  return { checked, alerts, captchas, errors };
}
