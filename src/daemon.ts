import { Bot, type Context } from "grammy";
import { runPriceCheck } from "./checker.js";
import {
  buildHelpMessage,
  isValidLazadaUrl,
  parsePriceInput,
} from "./commands.js";
import { loadConfig } from "./config.js";
import { escapeHtml, formatProductList, formatVnd } from "./format.js";
import { loadProducts, saveProducts } from "./storage.js";
import { createTelegramFetchConfig } from "./telegram.js";

function getIntervalMinutes(): number {
  const raw = process.env.CHECK_INTERVAL_MINUTES?.trim();
  if (!raw) {
    return 15;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return 15;
  }
  return Math.floor(parsed);
}

async function replyHtml(ctx: Context, htmlText: string): Promise<void> {
  await ctx.reply(htmlText, {
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
  });
}

async function main(): Promise<void> {
  const config = loadConfig();
  const intervalMinutes = getIntervalMinutes();
  const intervalMs = intervalMinutes * 60_000;

  const bot = new Bot(config.telegramBotToken, {
    client: {
      baseFetchConfig: createTelegramFetchConfig(),
    },
  });

  // Restrict bot commands strictly to the configured group/chat ID
  bot.use(async (ctx, next) => {
    if (String(ctx.chat?.id) !== String(config.telegramChatId)) {
      return;
    }
    await next();
  });

  let isChecking = false;
  let mutationQueue: Promise<void> = Promise.resolve();

  function enqueueMutation(task: () => Promise<void>): Promise<void> {
    const run = mutationQueue.then(task, task);
    mutationQueue = run.catch(() => {});
    return run;
  }

  async function sendToConfiguredChat(
    chatId: string,
    htmlText: string
  ): Promise<void> {
    await bot.api.sendMessage(chatId, htmlText, {
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
    });
  }

  async function executeCheck(): Promise<{
    checked: number;
    alerts: number;
    captchas: number;
    errors: number;
  }> {
    if (isChecking) {
      throw new Error("CHECK_IN_PROGRESS");
    }
    isChecking = true;
    try {
      return await runPriceCheck({
        productsPath: config.productsPath,
        chatId: config.telegramChatId,
        sendMessage: sendToConfiguredChat,
      });
    } finally {
      isChecking = false;
    }
  }

  bot.command(["start", "help"], async (ctx) => {
    await replyHtml(ctx, buildHelpMessage());
  });

  bot.command("list", async (ctx) => {
    const products = await loadProducts(config.productsPath);
    await replyHtml(ctx, formatProductList(products));
  });

  bot.command("add", async (ctx) => {
    const argsRaw = String(ctx.match ?? "").trim();
    const parts = argsRaw.split(/\s+/).filter(Boolean);

    if (parts.length < 2) {
      await replyHtml(
        ctx,
        "❌ Sai cú pháp. Dùng: <code>/add &lt;url_lazada&gt; &lt;giá_mục_tiêu&gt;</code>"
      );
      return;
    }

    const url = parts[0].trim();
    const targetPrice = parsePriceInput(parts[1]);

    if (!isValidLazadaUrl(url)) {
      await replyHtml(
        ctx,
        "❌ Link không hợp lệ. Vui lòng nhập URL Lazada (ví dụ <code>https://www.lazada.vn/...</code> hoặc <code>https://s.lazada.vn/...</code>)."
      );
      return;
    }

    if (targetPrice === null) {
      await replyHtml(
        ctx,
        "❌ Giá mục tiêu không hợp lệ. Ví dụ hợp lệ: <code>500000</code>, <code>500.000</code>, <code>500k</code>, <code>1.5tr</code>."
      );
      return;
    }

    await enqueueMutation(async () => {
      const products = await loadProducts(config.productsPath);
      const existing = products.find((p) => p.url === url);

      if (existing) {
        existing.targetPrice = targetPrice;
        await saveProducts(config.productsPath, products);
        await replyHtml(
          ctx,
          `🔄 Đã cập nhật giá mục tiêu cho <a href="${escapeHtml(url)}">sản phẩm</a> thành <b>${formatVnd(targetPrice)}</b>.`
        );
        return;
      }

      products.push({
        url,
        name: null,
        targetPrice,
        lastPrice: null,
        lowestPrice: null,
        lastCheckedAt: null,
        addedAt: new Date().toISOString(),
      });
      await saveProducts(config.productsPath, products);
      await replyHtml(
        ctx,
        `✅ Đã thêm sản phẩm vào danh sách theo dõi (STT <b>#${products.length}</b>).\n🎯 Giá mục tiêu: <b>${formatVnd(targetPrice)}</b>\n🔗 <a href="${escapeHtml(url)}">${escapeHtml(url)}</a>`
      );
    });
  });

  bot.command("remove", async (ctx) => {
    const argsRaw = String(ctx.match ?? "").trim();

    await enqueueMutation(async () => {
      const products = await loadProducts(config.productsPath);
      const index = Number.parseInt(argsRaw, 10);

      if (
        !/^\d+$/.test(argsRaw) ||
        !Number.isInteger(index) ||
        index < 1 ||
        index > products.length
      ) {
        await replyHtml(
          ctx,
          products.length === 0
            ? "📭 Danh sách hiện đang trống, không có sản phẩm để xóa."
            : `❌ Số thứ tự không hợp lệ. Vui lòng chọn từ <b>1</b> đến <b>${products.length}</b> (dùng <code>/list</code> để xem).`
        );
        return;
      }

      const [removed] = products.splice(index - 1, 1);
      await saveProducts(config.productsPath, products);
      const label = removed.name
        ? escapeHtml(removed.name)
        : escapeHtml(removed.url);
      await replyHtml(ctx, `🗑️ Đã xóa sản phẩm #${index}: <b>${label}</b>`);
    });
  });

  bot.command("check", async (ctx) => {
    if (isChecking) {
      await replyHtml(
        ctx,
        "⏳ Bot đang kiểm tra giá rồi, vui lòng đợi chút..."
      );
      return;
    }

    await replyHtml(ctx, "🔍 Đang kiểm tra giá tất cả sản phẩm...");

    try {
      const summary = await executeCheck();
      if (summary.checked === 0) {
        await replyHtml(ctx, "📭 Danh sách theo dõi đang trống.");
      } else {
        await replyHtml(
          ctx,
          `✅ Đã kiểm tra xong <b>${summary.checked}</b> sản phẩm (🔔 báo giá: ${summary.alerts}, ⚠️ CAPTCHA: ${summary.captchas}, ❌ lỗi: ${summary.errors}).`
        );
      }
    } catch (error) {
      if (error instanceof Error && error.message === "CHECK_IN_PROGRESS") {
        await replyHtml(
          ctx,
          "⏳ Bot đang kiểm tra giá rồi, vui lòng đợi chút..."
        );
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      console.error("[daemon] Lỗi khi chạy /check:", error);
      await replyHtml(
        ctx,
        `❌ Lỗi khi kiểm tra giá: <code>${escapeHtml(message)}</code>`
      );
    }
  });

  bot.catch((err) => {
    console.error("[daemon] Lỗi grammY:", err.error);
  });

  await bot.api
    .setMyCommands([
      { command: "add", description: "Thêm sản phẩm: /add <url> <giá_mục_tiêu>" },
      { command: "list", description: "Xem danh sách sản phẩm đang theo dõi" },
      { command: "remove", description: "Xóa sản phẩm: /remove <số_thứ_tự>" },
      { command: "check", description: "Kiểm tra giá ngay lập tức" },
      { command: "help", description: "Xem hướng dẫn sử dụng" },
    ])
    .catch((err) => {
      console.warn("[daemon] Không thể cập nhật menu lệnh:", err);
    });

  const timer = setInterval(() => {
    if (isChecking) {
      console.log(
        "[daemon] Bỏ qua lượt định kỳ vì lượt kiểm tra trước vẫn đang chạy."
      );
      return;
    }
    executeCheck().catch((err) => {
      console.error("[daemon] Lỗi trong lượt kiểm tra định kỳ:", err);
    });
  }, intervalMs);

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`[daemon] Nhận tín hiệu ${signal}, đang dừng bot...`);
    clearInterval(timer);
    await bot.stop();
    process.exit(0);
  };

  process.once("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.once("SIGTERM", () => {
    void shutdown("SIGTERM");
  });

  console.log(
    `[daemon] Khởi động bot (chu kỳ kiểm tra giá: ${intervalMinutes} phút/lần, chatId: ${config.telegramChatId})...`
  );

  await bot.start({
    drop_pending_updates: false,
    onStart: (botInfo) => {
      console.log(`[daemon] Đã kết nối Telegram: @${botInfo.username}`);
    },
  });
}

main().catch((error) => {
  console.error("[daemon] Lỗi khởi động nghiêm trọng:", error);
  process.exit(1);
});
