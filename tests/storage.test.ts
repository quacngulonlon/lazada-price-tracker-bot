import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  loadProducts,
  loadState,
  saveProducts,
  saveState,
} from "../src/storage.js";
import type { Product } from "../src/types.js";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "lazada-bot-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

describe("storage", () => {
  it("returns defaults when files do not exist", async () => {
    const dir = await makeTempDir();
    const products = await loadProducts(path.join(dir, "products.json"));
    const state = await loadState(path.join(dir, "state.json"));

    expect(products).toEqual([]);
    expect(state).toEqual({ lastUpdateId: 0 });
  });

  it("round-trips products and bot state", async () => {
    const dir = await makeTempDir();
    const productsPath = path.join(dir, "products.json");
    const statePath = path.join(dir, "state.json");

    const sampleProducts: Product[] = [
      {
        url: "https://www.lazada.vn/products/item-i1.html",
        name: "Sản phẩm test",
        targetPrice: 500000,
        lastPrice: 550000,
        lowestPrice: 550000,
        lastCheckedAt: "2026-12-13T04:00:00.000Z",
        addedAt: "2026-12-13T03:00:00.000Z",
      },
    ];

    await saveProducts(productsPath, sampleProducts);
    await saveState(statePath, { lastUpdateId: 12345 });

    expect(await loadProducts(productsPath)).toEqual(sampleProducts);
    expect(await loadState(statePath)).toEqual({ lastUpdateId: 12345 });
  });
});
