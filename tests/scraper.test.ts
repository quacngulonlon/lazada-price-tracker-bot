import { describe, expect, it } from "vitest";
import {
  detectCaptcha,
  extractFromJsonLd,
  parseVndPrice,
} from "../src/scraper.js";

describe("parseVndPrice", () => {
  it("parses Vietnamese formatted prices and numbers", () => {
    expect(parseVndPrice("1.290.000 ₫")).toBe(1290000);
    expect(parseVndPrice("₫89.000")).toBe(89000);
    expect(parseVndPrice("450,000 VND")).toBe(450000);
    expect(parseVndPrice("1290000.00")).toBe(1290000);
    expect(parseVndPrice(349000)).toBe(349000);
  });

  it("returns null for empty or invalid values", () => {
    expect(parseVndPrice("")).toBeNull();
    expect(parseVndPrice(null)).toBeNull();
    expect(parseVndPrice(undefined)).toBeNull();
    expect(parseVndPrice(0)).toBeNull();
    expect(parseVndPrice("Liên hệ")).toBeNull();
  });
});

describe("detectCaptcha", () => {
  it("detects captcha URLs and DOM markers", () => {
    expect(
      detectCaptcha(
        "https://www.lazada.vn/punish?x5secdata=abc",
        "<html></html>"
      )
    ).not.toBeNull();

    expect(
      detectCaptcha(
        "https://www.lazada.vn/products/test.html",
        '<div id="nc_1_n1z">Please slide to verify</div>'
      )
    ).not.toBeNull();

    expect(
      detectCaptcha(
        "https://www.lazada.vn/products/test.html",
        '<div class="baxia-dialog"></div>'
      )
    ).not.toBeNull();
  });

  it("returns null on normal product pages", () => {
    expect(
      detectCaptcha(
        "https://www.lazada.vn/products/tai-nghe-i123.html",
        '<html><body><h1>Tai nghe</h1><span class="pdp-price_type_normal">299.000 ₫</span></body></html>'
      )
    ).toBeNull();
  });
});

describe("extractFromJsonLd", () => {
  it("extracts product name and price from Product JSON-LD", () => {
    const jsonLd = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Product",
      name: "Bàn phím cơ XYZ",
      offers: {
        "@type": "Offer",
        price: "890000",
        priceCurrency: "VND",
      },
    });

    expect(extractFromJsonLd([jsonLd])).toEqual({
      name: "Bàn phím cơ XYZ",
      price: 890000,
    });
  });

  it("supports @graph and lowPrice offers", () => {
    const jsonLd = JSON.stringify({
      "@graph": [
        { "@type": "BreadcrumbList" },
        {
          "@type": "Product",
          name: "Tai nghe Bluetooth",
          offers: {
            "@type": "AggregateOffer",
            lowPrice: 450000,
          },
        },
      ],
    });

    expect(extractFromJsonLd(["{invalid", jsonLd])).toEqual({
      name: "Tai nghe Bluetooth",
      price: 450000,
    });
  });
});
