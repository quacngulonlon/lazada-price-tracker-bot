import https from "node:https";
import { Api, type ApiClientOptions } from "grammy";
import type { Update } from "grammy/types";

export interface FetchUpdatesResult {
  updates: Update[];
  nextLastUpdateId: number;
}

/**
 * Forces IPv4 connections to api.telegram.org so hosts with broken IPv6 routing
 * do not hang with ETIMEDOUT.
 */
export function createTelegramFetchConfig(): ApiClientOptions["baseFetchConfig"] {
  const agent = new https.Agent({ family: 4, keepAlive: true });
  return {
    agent,
  } as unknown as ApiClientOptions["baseFetchConfig"];
}

export class TelegramClient {
  private readonly api: Api;

  constructor(token: string) {
    this.api = new Api(token, {
      baseFetchConfig: createTelegramFetchConfig(),
    });
  }

  /**
   * Fetches all pending Telegram message updates starting from `lastUpdateId + 1`
   * using pagination, and returns the highest `update_id` across all received updates.
   */
  async fetchUpdates(lastUpdateId: number): Promise<FetchUpdatesResult> {
    const allUpdates: Update[] = [];
    let currentOffset = lastUpdateId > 0 ? lastUpdateId + 1 : undefined;
    let maxUpdateId = lastUpdateId;

    while (true) {
      const batch = await this.api.getUpdates({
        offset: currentOffset,
        timeout: 0,
        limit: 100,
        allowed_updates: ["message"],
      });

      if (batch.length === 0) {
        break;
      }

      for (const update of batch) {
        if (update.update_id > maxUpdateId) {
          maxUpdateId = update.update_id;
        }
        allUpdates.push(update);
      }

      if (batch.length < 100) {
        break;
      }

      currentOffset = maxUpdateId + 1;
    }

    return {
      updates: allUpdates,
      nextLastUpdateId: maxUpdateId,
    };
  }

  /**
   * Sends an HTML-formatted message to the configured Telegram chat with link previews disabled.
   */
  async sendMessage(chatId: string, htmlText: string): Promise<void> {
    await this.api.sendMessage(chatId, htmlText, {
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
    });
  }
}
