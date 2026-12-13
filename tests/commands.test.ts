import type { Update } from "grammy/types";
import { describe, expect, it } from "vitest";
import {
  isValidLazadaUrl,
  parsePriceInput,
  processUpdates,
} from "../src/commands.js";
import type { Product } from "../src/types.js";

function makeUpdate(
  updateId: number,
  chatId: number,
  text: string
): Update {
  return {
    update_id: updateId,
    message: {
      message_id: updateId,
      date: 1700000000,
      from: {
        id: 123456,
        is_bot: false,
        first_name: "Tester",
      },
      chat: {
        id: chatId,
        type: "supergroup",
        title: "Test Group",
      },
      text,
    },
  };
}

describe("parsePriceInput", () => {
  it("parses plain, dotted, comma-separated, k, and tr/m formats", () => {
    expect(parsePriceInput("500000")).toBe(500000);
    expect(parsePriceInput("500.000")).toBe(500000);
    expect(parsePriceInput("1,290,000")).toBe(1290000);
    expect(parsePriceInput("500k")).toBe(500000);
    expect(parsePriceInput("500K")).toBe(500000);
    expect(parsePriceInput("1.5tr")).toBe(1500000);
    expect(parsePriceInput("1,5tr")).toBe(1500000);
    expect(parsePriceInput("2m")).toBe(2000000);
  });

  it("rejects zero, negative, or invalid inputs", () => {
    expect(parsePriceInput("0")).toBeNull();
    expect(parsePriceInput("-100")).toBeNull();
    expect(parsePriceInput("abc")).toBeNull();
    expect(parsePriceInput("")).toBeNull();
  });
});

describe("isValidLazadaUrl", () => {
  it("accepts lazada.vn domains and rejects others", () => {
    expect(isValidLazadaUrl("https://www.lazada.vn/products/abc-i123.html")).toBe(true);
    expect(isValidLazadaUrl("https://s.lazada.vn/s.12345")).toBe(true);
    expect(isValidLazadaUrl("https://lazada.vn/products/xyz.html")).toBe(true);
    expect(isValidLazadaUrl("https://shopee.vn/product/123")).toBe(false);
    expect(isValidLazadaUrl("https://notlazada.vn/item")).toBe(false);
    expect(isValidLazadaUrl("ftp://www.lazada.vn/item")).toBe(false);
    expect(isValidLazadaUrl("not-a-url")).toBe(false);
  });
});

describe("processUpdates", () => {
  const allowedChatId = "-100123456";
  const nowIso = "2026-12-13T04:00:00.000Z";

  it("adds product, supports @botname suffix, and updates duplicate URL", () => {
    const updates: Update[] = [
      makeUpdate(
        1,
        -100123456,
        "/add@MyLazadaBot https://www.lazada.vn/products/a.html 500k"
      ),
      makeUpdate(
        2,
        -100123456,
        "/add https://www.lazada.vn/products/a.html 450.000"
      ),
    ];

    const result = processUpdates(updates, [], allowedChatId, nowIso);
    expect(result.changed).toBe(true);
    expect(result.products).toHaveLength(1);
    expect(result.products[0]).toEqual({
      url: "https://www.lazada.vn/products/a.html",
      name: null,
      targetPrice: 450000,
      lastPrice: null,
      lowestPrice: null,
      lastCheckedAt: null,
      addedAt: nowIso,
    });
    expect(result.replies).toHaveLength(2);
    expect(result.replies[0]).toContain("500.000₫");
    expect(result.replies[1]).toContain("450.000₫");
  });

  it("ignores commands from unauthorized chat IDs", () => {
    const updates: Update[] = [
      makeUpdate(10, -999999, "/add https://www.lazada.vn/products/a.html 500k"),
    ];
    const result = processUpdates(updates, [], allowedChatId, nowIso);
    expect(result.changed).toBe(false);
    expect(result.products).toHaveLength(0);
    expect(result.replies).toHaveLength(0);
  });

  it("handles /remove valid and out-of-range indices", () => {
    const initial: Product[] = [
      {
        url: "https://www.lazada.vn/products/1.html",
        name: "Sản phẩm 1",
        targetPrice: 200000,
        lastPrice: 250000,
        lowestPrice: 250000,
        lastCheckedAt: nowIso,
        addedAt: nowIso,
      },
    ];

    const invalid = processUpdates(
      [makeUpdate(1, -100123456, "/remove 5")],
      initial,
      allowedChatId,
      nowIso
    );
    expect(invalid.changed).toBe(false);
    expect(invalid.products).toHaveLength(1);
    expect(invalid.replies[0]).toContain("không hợp lệ");

    const valid = processUpdates(
      [makeUpdate(2, -100123456, "/remove 1")],
      initial,
      allowedChatId,
      nowIso
    );
    expect(valid.changed).toBe(true);
    expect(valid.products).toHaveLength(0);
    expect(valid.replies[0]).toContain("Đã xóa sản phẩm #1");
  });

  it("formats /list for empty and populated lists", () => {
    const emptyRes = processUpdates(
      [makeUpdate(1, -100123456, "/list")],
      [],
      allowedChatId,
      nowIso
    );
    expect(emptyRes.replies[0]).toContain("trống");

    const initial: Product[] = [
      {
        url: "https://www.lazada.vn/products/1.html",
        name: "Chuột không dây",
        targetPrice: 300000,
        lastPrice: 350000,
        lowestPrice: 350000,
        lastCheckedAt: nowIso,
        addedAt: nowIso,
      },
    ];
    const listRes = processUpdates(
      [makeUpdate(2, -100123456, "/list@MyBot")],
      initial,
      allowedChatId,
      nowIso
    );
    expect(listRes.replies[0]).toContain("Chuột không dây");
    expect(listRes.replies[0]).toContain("300.000₫");
    expect(listRes.replies[0]).toContain("350.000₫");
  });
});
