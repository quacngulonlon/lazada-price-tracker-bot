import type { Update } from "grammy/types";
import { escapeHtml, formatProductList, formatVnd } from "./format.js";
import type { Product } from "./types.js";

export interface ProcessUpdatesResult {
  products: Product[];
  replies: string[];
  changed: boolean;
}

/**
 * Parses flexible Vietnamese price inputs such as:
 * "500000", "500.000", "500,000", "500k", "1.5tr", "1,5m".
 */
export function parsePriceInput(raw: string): number | null {
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, "");
  if (!cleaned) {
    return null;
  }

  const suffixMatch = cleaned.match(/^([0-9.,]+)(k|tr|m)?$/);
  if (!suffixMatch) {
    return null;
  }

  const numPart = suffixMatch[1];
  const suffix = suffixMatch[2] ?? "";

  let value: number;
  if (suffix === "k" || suffix === "tr" || suffix === "m") {
    // Allow decimal comma or dot with unit suffixes (e.g. "1.5tr" or "1,5tr")
    if ((numPart.match(/[.,]/g) ?? []).length > 1) {
      return null;
    }
    const normalized = Number(numPart.replace(",", "."));
    if (!Number.isFinite(normalized)) {
      return null;
    }
    const multiplier = suffix === "k" ? 1_000 : 1_000_000;
    value = Math.round(normalized * multiplier);
  } else {
    // Without suffix: strip thousand separators (e.g. 500.000 or 1,290,000)
    const digitsOnly = numPart.replace(/[.,]/g, "");
    if (!/^\d+$/.test(digitsOnly)) {
      return null;
    }
    value = Number(digitsOnly);
  }

  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }

  return Math.round(value);
}

/**
 * Validates that the URL uses http(s) and points to a lazada.vn domain.
 */
export function isValidLazadaUrl(raw: string): boolean {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return false;
    }
    const host = url.hostname.toLowerCase();
    return host === "lazada.vn" || host.endsWith(".lazada.vn");
  } catch {
    return false;
  }
}

export function buildHelpMessage(): string {
  return [
    "🤖 <b>Hướng dẫn sử dụng Lazada Price Tracker Bot:</b>",
    "",
    "• <code>/add &lt;url_lazada&gt; &lt;giá_mục_tiêu&gt;</code> — Thêm hoặc cập nhật sản phẩm",
    "  Ví dụ: <code>/add https://www.lazada.vn/products/... 500k</code>",
    "  Hỗ trợ giá: <code>500000</code>, <code>500.000</code>, <code>500k</code>, <code>1.5tr</code>",
    "• <code>/list</code> — Xem danh sách sản phẩm đang theo dõi",
    "• <code>/remove &lt;số_thứ_tự&gt;</code> — Xóa sản phẩm theo STT trong /list",
    "• <code>/check</code> — Kiểm tra giá ngay lập tức",
    "• <code>/help</code> — Xem hướng dẫn này",
  ].join("\n");
}

/**
 * Processes Telegram updates from `allowedChatId` and returns updated product list & replies.
 */
export function processUpdates(
  updates: Update[],
  currentProducts: Product[],
  allowedChatId: string,
  nowIso: string = new Date().toISOString()
): ProcessUpdatesResult {
  const products = currentProducts.map((p) => ({ ...p }));
  const replies: string[] = [];
  let changed = false;

  for (const update of updates) {
    const message = update.message;
    if (!message || !message.text) {
      continue;
    }

    if (String(message.chat.id) !== String(allowedChatId)) {
      continue;
    }

    const text = message.text.trim();
    const match = text.match(/^\/([a-zA-Z]+)(?:@[a-zA-Z0-9_]+)?(?:\s+(.*))?$/s);
    if (!match) {
      continue;
    }

    const command = match[1].toLowerCase();
    const argsRaw = (match[2] ?? "").trim();

    if (command === "help" || command === "start") {
      replies.push(buildHelpMessage());
      continue;
    }

    if (command === "list") {
      replies.push(formatProductList(products));
      continue;
    }

    if (command === "add") {
      const parts = argsRaw.split(/\s+/).filter(Boolean);
      if (parts.length < 2) {
        replies.push(
          "❌ Sai cú pháp. Dùng: <code>/add &lt;url_lazada&gt; &lt;giá_mục_tiêu&gt;</code>"
        );
        continue;
      }

      const url = parts[0].trim();
      const targetPrice = parsePriceInput(parts[1]);

      if (!isValidLazadaUrl(url)) {
        replies.push(
          "❌ Link không hợp lệ. Vui lòng nhập URL Lazada (ví dụ <code>https://www.lazada.vn/...</code> hoặc <code>https://s.lazada.vn/...</code>)."
        );
        continue;
      }

      if (targetPrice === null) {
        replies.push(
          "❌ Giá mục tiêu không hợp lệ. Ví dụ hợp lệ: <code>500000</code>, <code>500.000</code>, <code>500k</code>, <code>1.5tr</code>."
        );
        continue;
      }

      const existing = products.find((p) => p.url === url);
      if (existing) {
        existing.targetPrice = targetPrice;
        changed = true;
        replies.push(
          `🔄 Đã cập nhật giá mục tiêu cho <a href="${escapeHtml(url)}">sản phẩm</a> thành <b>${formatVnd(targetPrice)}</b>.`
        );
      } else {
        products.push({
          url,
          name: null,
          targetPrice,
          lastPrice: null,
          lowestPrice: null,
          lastCheckedAt: null,
          addedAt: nowIso,
        });
        changed = true;
        replies.push(
          `✅ Đã thêm sản phẩm vào danh sách theo dõi (STT <b>#${products.length}</b>).\n🎯 Giá mục tiêu: <b>${formatVnd(targetPrice)}</b>\n🔗 <a href="${escapeHtml(url)}">${escapeHtml(url)}</a>`
        );
      }
      continue;
    }

    if (command === "remove") {
      const index = Number.parseInt(argsRaw, 10);
      if (
        !/^\d+$/.test(argsRaw) ||
        !Number.isInteger(index) ||
        index < 1 ||
        index > products.length
      ) {
        replies.push(
          products.length === 0
            ? "📭 Danh sách hiện đang trống, không có sản phẩm để xóa."
            : `❌ Số thứ tự không hợp lệ. Vui lòng chọn từ <b>1</b> đến <b>${products.length}</b> (dùng <code>/list</code> để xem).`
        );
        continue;
      }

      const [removed] = products.splice(index - 1, 1);
      changed = true;
      const label = removed.name
        ? escapeHtml(removed.name)
        : escapeHtml(removed.url);
      replies.push(`🗑️ Đã xóa sản phẩm #${index}: <b>${label}</b>`);
      continue;
    }
  }

  return { products, replies, changed };
}
