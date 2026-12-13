import type { Product } from "./types.js";

/**
 * Escapes HTML special characters for Telegram HTML parse_mode.
 */
export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * Formats an integer VND amount (e.g. 1290000 -> "1.290.000₫").
 */
export function formatVnd(amount: number): string {
  const formatted = new Intl.NumberFormat("vi-VN").format(Math.round(amount));
  return `${formatted}₫`;
}

/**
 * Formats a product display label using its scraped name or shortened URL.
 */
export function formatProductLabel(product: Product): string {
  if (product.name && product.name.trim().length > 0) {
    return escapeHtml(product.name.trim());
  }
  return escapeHtml(shortenUrl(product.url));
}

function shortenUrl(url: string): string {
  if (url.length <= 64) {
    return url;
  }
  return `${url.slice(0, 61)}...`;
}

/**
 * Builds the /list response in Telegram HTML format.
 */
export function formatProductList(products: Product[]): string {
  if (products.length === 0) {
    return [
      "📭 <b>Danh sách theo dõi đang trống.</b>",
      "Dùng lệnh <code>/add &lt;link_lazada&gt; &lt;giá_mục_tiêu&gt;</code> để thêm sản phẩm.",
    ].join("\n");
  }

  const lines: string[] = [
    `📋 <b>Đang theo dõi ${products.length} sản phẩm:</b>`,
    "",
  ];

  products.forEach((product, idx) => {
    const label = formatProductLabel(product);
    const target = formatVnd(product.targetPrice);
    const current =
      product.lastPrice !== null ? formatVnd(product.lastPrice) : "Chưa kiểm tra";
    const safeUrl = escapeHtml(product.url);

    lines.push(
      `<b>${idx + 1}.</b> <a href="${safeUrl}">${label}</a>`,
      `   🎯 Mục tiêu: <b>${target}</b> | 💰 Gần nhất: <b>${current}</b>`
    );
  });

  return lines.join("\n");
}

/**
 * Builds a single combined alert message when price hits target and/or drops vs previous check.
 */
export function formatPriceAlert(
  product: Product,
  newPrice: number,
  prevPrice: number | null,
  hitTarget: boolean,
  dropped: boolean
): string {
  const reasons: string[] = [];
  if (hitTarget) {
    reasons.push("Đạt ngưỡng giá mục tiêu");
  }
  if (dropped) {
    reasons.push("Giảm so với lần kiểm tra trước");
  }

  const label = formatProductLabel(product);
  const safeUrl = escapeHtml(product.url);

  const lines: string[] = [
    `🔔 <b>CẢNH BÁO GIÁ LAZADA</b>`,
    `📌 <b>Lý do:</b> ${escapeHtml(reasons.join(" + "))}`,
    `🛍️ <b>Sản phẩm:</b> <a href="${safeUrl}">${label}</a>`,
    `💸 <b>Giá hiện tại:</b> <b>${formatVnd(newPrice)}</b>`,
    `🎯 <b>Giá mục tiêu:</b> ${formatVnd(product.targetPrice)}`,
  ];

  if (prevPrice !== null) {
    const diff = newPrice - prevPrice;
    const diffLabel =
      diff < 0
        ? `giảm ${formatVnd(Math.abs(diff))}`
        : diff > 0
          ? `tăng ${formatVnd(diff)}`
          : "không đổi";
    lines.push(`📉 <b>Lần trước:</b> ${formatVnd(prevPrice)} (${diffLabel})`);
  }

  lines.push(`🔗 <a href="${safeUrl}">Mở trang sản phẩm</a>`);
  return lines.join("\n");
}

/**
 * Builds a CAPTCHA warning message without attempting any bypass.
 */
export function formatCaptchaAlert(product: Product, reason: string): string {
  const label = formatProductLabel(product);
  const safeUrl = escapeHtml(product.url);
  return [
    `⚠️ <b>LAZADA YÊU CẦU XÁC MINH (CAPTCHA)</b>`,
    `🛍️ <b>Sản phẩm:</b> <a href="${safeUrl}">${label}</a>`,
    `🔍 <b>Chi tiết:</b> ${escapeHtml(reason)}`,
    `ℹ️ Bot tự động bỏ qua sản phẩm này ở lượt kiểm tra hiện tại.`,
  ].join("\n");
}
