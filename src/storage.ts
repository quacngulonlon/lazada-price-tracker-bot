import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { BotState, Product } from "./types.js";

function isEnoent(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "ENOENT"
  );
}

async function writeJsonFile(filePath: string, data: unknown): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const serialized = `${JSON.stringify(data, null, 2)}\n`;
  await writeFile(filePath, serialized, "utf8");
}

/**
 * Loads tracked products from JSON file, returning an empty list if the file does not exist.
 */
export async function loadProducts(filePath: string): Promise<Product[]> {
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      throw new Error(`File ${filePath} phải chứa một mảng JSON.`);
    }
    return parsed as Product[];
  } catch (error) {
    if (isEnoent(error)) {
      return [];
    }
    throw error;
  }
}

/**
 * Saves tracked products to JSON file with stable 2-space indentation.
 */
export async function saveProducts(
  filePath: string,
  products: Product[]
): Promise<void> {
  await writeJsonFile(filePath, products);
}

/**
 * Loads bot state from JSON file, defaulting to lastUpdateId = 0 if missing.
 */
export async function loadState(filePath: string): Promise<BotState> {
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      typeof (parsed as Partial<BotState>).lastUpdateId !== "number" ||
      !Number.isFinite((parsed as Partial<BotState>).lastUpdateId)
    ) {
      throw new Error(`File ${filePath} không đúng định dạng BotState.`);
    }
    return { lastUpdateId: (parsed as BotState).lastUpdateId };
  } catch (error) {
    if (isEnoent(error)) {
      return { lastUpdateId: 0 };
    }
    throw error;
  }
}

/**
 * Saves bot state to JSON file with stable 2-space indentation.
 */
export async function saveState(
  filePath: string,
  state: BotState
): Promise<void> {
  await writeJsonFile(filePath, state);
}
