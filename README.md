# Lazada Price Tracker Bot (Telegram + GitHub Actions)

Bot theo dõi giá sản phẩm Lazada bằng **Node.js / TypeScript + Playwright + grammY**, chạy hoàn toàn tự động mỗi **15 phút** trên **GitHub Actions** và lưu danh sách sản phẩm (`products.json`) cùng trạng thái (`state.json`) trực tiếp trong repository.

## Tính năng chính

- **Quản lý qua nhóm Telegram** (xử lý khi tới lượt chạy hoặc bấm chạy tay):
  - `/add <url_lazada> <giá_mục_tiêu>`: Thêm sản phẩm mới hoặc cập nhật giá mục tiêu nếu link đã có. Hỗ trợ nhiều kiểu nhập giá (`500000`, `500.000`, `500k`, `1.5tr`).
  - `/list`: Xem danh sách sản phẩm đang theo dõi kèm giá mục tiêu và giá lần kiểm tra gần nhất.
  - `/remove <số_thứ_tự>`: Xóa sản phẩm theo số thứ tự trong `/list`.
  - `/help`: Xem hướng dẫn lệnh.
- **Thông báo thông minh**: Gửi tin nhắn về đúng nhóm Telegram khi giá hiện tại `<= giá mục tiêu` hoặc **giảm so với lần kiểm tra trước**.
- **An toàn trước chống bot**: Nếu gặp trang xác minh / CAPTCHA của Lazada, bot sẽ gửi cảnh báo về nhóm Telegram và bỏ qua sản phẩm đó (không crash và không tự vượt CAPTCHA).
- **Tự động lưu lịch sử**: GitHub Actions tự `git commit` & `git push` lại `products.json` và `state.json`.

---

## Hướng dẫn cài đặt trên GitHub

### Bước 1: Tạo Telegram Bot
1. Mở Telegram, chat với [@BotFather](https://t.me/BotFather) và chạy lệnh `/newbot`.
2. Đặt tên và username cho bot → nhận **Bot Token** (`TELEGRAM_BOT_TOKEN`).
3. **Quan trọng để bot đọc được lệnh `/add`, `/remove`, `/list` trong nhóm**:
   - Trong `@BotFather`, gửi `/setprivacy` → chọn bot của bạn → chọn **Disable** (hoặc cấp quyền Admin cho bot trong nhóm). Nếu không tắt Privacy Mode, bot sẽ không nhận được lệnh khi bạn gõ trong nhóm chat.

### Bước 2: Lấy `TELEGRAM_CHAT_ID` của nhóm
1. Tạo một nhóm Telegram (hoặc dùng nhóm sẵn có) và **thêm bot vào nhóm**.
2. Gửi 1 tin nhắn bất kỳ vào nhóm (ví dụ `/list` hoặc `hello`).
3. Mở trình duyệt truy cập URL sau (thay `<TOKEN>` bằng Bot Token của bạn):
   ```text
   https://api.telegram.org/bot<TOKEN>/getUpdates
   ```
4. Tìm trường `"chat": { "id": -100xxxxxxxxxx, ... }` trong kết quả JSON — giá trị số âm đó chính là `TELEGRAM_CHAT_ID`.

### Bước 3: Push code lên GitHub & Cấu hình Secrets
1. Tạo repository trên GitHub và push toàn bộ mã nguồn lên nhánh mặc định (`main`).
2. Vào **Settings → Secrets and variables → Actions → New repository secret**, thêm 2 secrets:
   - `TELEGRAM_BOT_TOKEN`: Token từ BotFather.
   - `TELEGRAM_CHAT_ID`: ID nhóm Telegram vừa lấy (ví dụ `-1001234567890`).
3. Vào tab **Actions** trên GitHub:
   - Bật Workflows nếu GitHub hỏi xác nhận.
   - Chọn workflow **Check Lazada Prices** → bấm **Run workflow** để chạy thử ngay lập tức.

> **Lưu ý về GitHub Actions & Private Repo:**
> - Với **Public repo**, GitHub Actions miễn phí không giới hạn phút chạy (nhưng không nên để thông tin nhạy cảm vào `products.json` — token/chat ID đã nằm an toàn trong Secrets).
> - Với **Private repo**, GitHub miễn phí 2.000 phút/tháng; chạy mỗi 15 phút có thể vượt 2.000 phút/tháng. Nếu dùng Private repo, bạn có thể đổi dòng `cron: '*/15 * * * *'` trong `.github/workflows/check-price.yml` thành `cron: '*/30 * * * *'` (30 phút/lần) hoặc `cron: '0 * * * *'` (1 giờ/lần).

---

## Chạy nền trên máy Linux (`systemd --user`)

Bot hỗ trợ chạy liên tục bằng `npm start` (`src/daemon.ts`) để phản hồi ngay lập tức các lệnh `/add`, `/list`, `/remove`, `/check`, `/help` và tự động kiểm tra giá định kỳ mỗi `15` phút (tùy chỉnh qua `CHECK_INTERVAL_MINUTES` trong `.env`).

Các lệnh quản lý dịch vụ `lazada-price-bot.service`:
```bash
# Xem trạng thái bot
systemctl --user status lazada-price-bot.service --no-pager

# Xem log realtime
journalctl --user -u lazada-price-bot.service -f

# Khởi động lại bot (ví dụ sau khi sửa code hoặc .env)
systemctl --user restart lazada-price-bot.service

# Tắt / bật bot
systemctl --user stop lazada-price-bot.service
systemctl --user start lazada-price-bot.service
```

---

## Chạy thử thủ công & Kiểm thử

1. Cài đặt dependencies & trình duyệt Chromium cho Playwright:
   ```bash
   npm install
   npx playwright install chromium
   ```
2. Tạo file `.env` từ `.env.example` và điền token + chat ID:
   ```bash
   cp .env.example .env
   ```
3. Chạy daemon trực tiếp (phản hồi lệnh realtime + check định kỳ):
   ```bash
   npm start
   ```
4. Hoặc chạy kiểm tra một lượt duy nhất:
   ```bash
   npm run check
   ```
5. Chạy kiểm tra TypeScript & unit test:
   ```bash
   npm run typecheck
   npm test
   ```
