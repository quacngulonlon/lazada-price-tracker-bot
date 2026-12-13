export interface Product {
  url: string;
  name: string | null;
  targetPrice: number;
  lastPrice: number | null;
  lowestPrice: number | null;
  lastCheckedAt: string | null;
  addedAt: string;
}

export interface BotState {
  lastUpdateId: number;
}

export type ScrapeResult =
  | {
      status: "ok";
      price: number;
      name: string | null;
      finalUrl: string;
    }
  | {
      status: "captcha";
      reason: string;
      finalUrl: string;
    }
  | {
      status: "out_of_stock";
      name: string | null;
      finalUrl: string;
    }
  | {
      status: "error";
      reason: string;
      finalUrl?: string;
    };

export interface AppConfig {
  telegramBotToken: string;
  telegramChatId: string;
  productsPath: string;
  statePath: string;
}
