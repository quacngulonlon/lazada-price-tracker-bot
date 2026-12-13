import { chromium } from "playwright";
import type { Product, ScrapeResult } from "./types.js";

const PRICE_SELECTORS = [
  ".pdp-price_type_normal",
  ".pdp-product-price .pdp-price",
  '[class*="pdp-price"]',
];

const TITLE_SELECTORS = [
  "h1.pdp-mod-product-badge-title",
  "h1",
];

const CAPTCHA_URL_PATTERNS = [
  "punish",
  "baxia",
  "captcha",
  "verify",
  "sec.lazada",
];

const CAPTCHA_DOM_PATTERNS = [
  "nc_1_n1z",
  "baxia-dialog",
  "rgv587_flag",
  "please slide to verify",
  "access denied",
  "xác minh",
  "iframe[src*=\"punish\"]",
  "iframe[src*=\"captcha\"]",
];

const OUT_OF_STOCK_PATTERNS = [
  "hết hàng",
  "out of stock",
  "sản phẩm này hiện không còn kinh doanh",
  "ngừng kinh doanh",
];

/**
 * Parses a Vietnamese currency string or numeric value into an integer VND amount.
 */
export function parseVndPrice(
  raw: string | number | null | undefined
): number | null {
  if (raw === null || raw === undefined) {
    return null;
  }

  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw <= 0) {
      return null;
    }
    return Math.round(raw);
  }

  const text = raw.trim();
  if (!text) {
    return null;
  }

  // Handle decimal format without thousand separators like "1290000.00" from JSON-LD
  if (/^\d+\.\d{1,2}$/.test(text)) {
    const parsed = Number(text);
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
  }

  // Strip currency markers, whitespace, dots and commas used as thousand separators
  const cleaned = text
    .replace(/[₫đ]/gi, "")
    .replace(/vnd/gi, "")
    .replace(/[\s.,]/g, "");

  const match = cleaned.match(/\d+/);
  if (!match) {
    return null;
  }

  const value = Number(match[0]);
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }

  return Math.round(value);
}

/**
 * Detects anti-bot or CAPTCHA challenges from URL and page HTML/text.
 * Never attempts to bypass or solve any detected challenge.
 */
export function detectCaptcha(url: string, htmlOrText: string): string | null {
  const lowerUrl = url.toLowerCase();
  for (const pattern of CAPTCHA_URL_PATTERNS) {
    if (lowerUrl.includes(pattern)) {
      return `URL chuyển hướng chứa dấu hiệu xác minh (${pattern})`;
    }
  }

  const lowerContent = htmlOrText.toLowerCase();
  for (const pattern of CAPTCHA_DOM_PATTERNS) {
    if (lowerContent.includes(pattern)) {
      return `Trang hiển thị thử thách xác minh (${pattern})`;
    }
  }

  if (
    lowerContent.includes("punish") &&
    (lowerContent.includes("lazada") || lowerContent.includes("baxia"))
  ) {
    return "Phát hiện trang chặn chống bot (punish)";
  }

  return null;
}

interface JsonLdNode {
  "@type"?: unknown;
  "@graph"?: unknown;
  name?: unknown;
  offers?: unknown;
}

function isProductType(typeVal: unknown): boolean {
  if (typeof typeVal === "string") {
    return typeVal.toLowerCase() === "product";
  }
  if (Array.isArray(typeVal)) {
    return typeVal.some(
      (item) => typeof item === "string" && item.toLowerCase() === "product"
    );
  }
  return false;
}

function collectJsonLdNodes(value: unknown, out: JsonLdNode[]): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectJsonLdNodes(item, out);
    }
    return;
  }
  if (typeof value !== "object" || value === null) {
    return;
  }
  const node = value as JsonLdNode;
  out.push(node);
  if (node["@graph"] !== undefined) {
    collectJsonLdNodes(node["@graph"], out);
  }
}

function extractOfferPrice(offers: unknown): number | null {
  if (Array.isArray(offers)) {
    for (const offer of offers) {
      const price = extractOfferPrice(offer);
      if (price !== null) {
        return price;
      }
    }
    return null;
  }
  if (typeof offers !== "object" || offers === null) {
    return null;
  }
  const obj = offers as Record<string, unknown>;
  const candidates = [obj.price, obj.lowPrice, obj.highPrice];
  for (const candidate of candidates) {
    if (typeof candidate === "string" || typeof candidate === "number") {
      const parsed = parseVndPrice(candidate);
      if (parsed !== null) {
        return parsed;
      }
    }
  }
  return null;
}

/**
 * Extracts product name and price from `<script type="application/ld+json">` strings.
 */
export function extractFromJsonLd(jsonLdStrings: string[]): {
  price: number | null;
  name: string | null;
} {
  let foundName: string | null = null;
  let foundPrice: number | null = null;

  for (const raw of jsonLdStrings) {
    const trimmed = raw.trim();
    if (!trimmed) {
      continue;
    }
    try {
      const parsed: unknown = JSON.parse(trimmed);
      const nodes: JsonLdNode[] = [];
      collectJsonLdNodes(parsed, nodes);

      for (const node of nodes) {
        if (!isProductType(node["@type"])) {
          continue;
        }
        if (
          foundName === null &&
          typeof node.name === "string" &&
          node.name.trim().length > 0
        ) {
          foundName = node.name.trim();
        }
        if (foundPrice === null && node.offers !== undefined) {
          foundPrice = extractOfferPrice(node.offers);
        }
        if (foundName !== null && foundPrice !== null) {
          return { price: foundPrice, name: foundName };
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks and continue
    }
  }

  return { price: foundPrice, name: foundName };
}

function randomDelayMs(minMs: number, maxMs: number): number {
  return Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Scrapes Lazada product pages sequentially using a shared headless Chromium instance.
 */
export async function checkProductPrices(
  products: Product[]
): Promise<Map<string, ScrapeResult>> {
  const results = new Map<string, ScrapeResult>();
  if (products.length === 0) {
    return results;
  }

  const browser = await chromium.launch({ headless: true });

  try {
    const context = await browser.newContext({
      locale: "vi-VN",
      timezoneId: "Asia/Ho_Chi_Minh",
      viewport: { width: 1366, height: 768 },
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36",
    });

    for (let i = 0; i < products.length; i++) {
      const product = products[i];
      if (i > 0) {
        await sleep(randomDelayMs(2000, 4000));
      }

      const page = await context.newPage();
      page.setDefaultTimeout(30_000);

      try {
        await page.goto(product.url, {
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });

        // Wait briefly for either product price or challenge container
        await page
          .waitForSelector(
            [
              ...PRICE_SELECTORS,
              "#nc_1_n1z",
              ".baxia-dialog",
              'iframe[src*="punish"]',
              'iframe[src*="captcha"]',
            ].join(", "),
            { timeout: 6_000 }
          )
          .catch(() => {
            // Continue with whatever content is available
          });

        const finalUrl = page.url();
        const html = await page.content();

        // Check CAPTCHA / anti-bot FIRST and stop immediately if found
        const captchaReason = detectCaptcha(finalUrl, html);
        if (captchaReason !== null) {
          results.set(product.url, {
            status: "captcha",
            reason: captchaReason,
            finalUrl,
          });
          continue;
        }

        // Layer 1: JSON-LD metadata
        const jsonLdStrings = await page
          .locator('script[type="application/ld+json"]')
          .allInnerTexts()
          .catch(() => [] as string[]);
        const jsonLd = extractFromJsonLd(jsonLdStrings);

        let name = jsonLd.name;
        let price = jsonLd.price;

        // Layer 2: DOM selectors fallback
        if (name === null) {
          for (const selector of TITLE_SELECTORS) {
            const text = await page
              .locator(selector)
              .first()
              .innerText({ timeout: 1_500 })
              .catch(() => null);
            if (text && text.trim().length > 0) {
              name = text.trim();
              break;
            }
          }
          if (name === null) {
            const ogTitle = await page
              .locator('meta[property="og:title"]')
              .first()
              .getAttribute("content", { timeout: 1_500 })
              .catch(() => null);
            if (ogTitle && ogTitle.trim().length > 0) {
              name = ogTitle.trim();
            }
          }
        }

        if (price === null) {
          for (const selector of PRICE_SELECTORS) {
            const rawPrice = await page
              .locator(selector)
              .first()
              .innerText({ timeout: 1_500 })
              .catch(() => null);
            const parsed = parseVndPrice(rawPrice);
            if (parsed !== null) {
              price = parsed;
              break;
            }
          }
        }

        if (price !== null) {
          results.set(product.url, {
            status: "ok",
            price,
            name,
            finalUrl,
          });
          continue;
        }

        // Layer 3: Check out-of-stock state before reporting parse error
        const bodyText = (
          await page.locator("body").innerText().catch(() => "")
        ).toLowerCase();
        const isOutOfStock = OUT_OF_STOCK_PATTERNS.some((pattern) =>
          bodyText.includes(pattern)
        );
        if (isOutOfStock) {
          results.set(product.url, {
            status: "out_of_stock",
            name,
            finalUrl,
          });
          continue;
        }

        results.set(product.url, {
          status: "error",
          reason: "Không tìm thấy giá trên trang Lazada.",
          finalUrl,
        });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : String(error);
        results.set(product.url, {
          status: "error",
          reason: message,
          finalUrl: page.url(),
        });
      } finally {
        await page.close().catch(() => {});
      }
    }
  } finally {
    await browser.close().catch(() => {});
  }

  return results;
}
