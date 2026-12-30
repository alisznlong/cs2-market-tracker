# berry's market tracker

Bot Discord tra giá skin & kiểm tra thông tin player CS2 nhanh gọn ngay trong server của bạn.

---

## Bot có gì?

- **Tra giá 2 chế độ**: Tìm nhanh bằng từ khóa (`/market-get`) hoặc lọc từng bước (`/market`).
- **Tách riêng từng Phase**: Skin Doppler / Gamma Doppler hiển thị rõ `Phase 1–4`, `Ruby`, `Sapphire`, `Black Pearl`, `Emerald` kèm ảnh và giá riêng cho từng phase.
- **Đầy đủ mặt hàng**: Súng, Dao, Găng tay, Cases, Stickers, Agents, Charms, Music Kits...
- **Quy đổi VND tự động**: Xem giá **CSFloat (USD / VND)** và **Buff163 (CNY / VND)** với giá thấp nhất và trung bình 7 ngày.
- **Tra cứu player CS2 (`/steam`)**: Xem nhanh thông tin Steam, Friend Code, giờ chơi, tình trạng ban, Faceit Level/Elo, Premier Rating và Leetify.

---

## 1. Tra giá nhanh với `/market-get`

Cách nhanh nhất để check giá — chỉ cần gõ tên món đồ + độ mòn, không cần chọn nhiều bước:

```text
/market-get gut knife crimson web ft
/market-get butterfly lore ft
/market-get ak redline st ft
/market-get m9 doppler p2 fn
/market-get deagle blaze fn
/market-get kilowatt case
```

Gõ xong bạn có thể bấm chọn trong danh sách gợi ý hoặc nhấn **Enter** luôn.

### Mẹo gõ tắt cho lẹ

| Nhóm | Gõ tắt | Ý nghĩa |
| --- | --- | --- |
| **Wear** | `fn`, `mw`, `ft`, `ww`, `bs` | Factory New, Minimal Wear, Field-Tested, Well-Worn, Battle-Scarred |
| **Variant** | `st`, `sv` | StatTrak™, Souvenir |
| **Phase** | `p1`, `p2`, `p3`, `p4`, `bp` | Phase 1–4, Black Pearl *(hoặc gõ thẳng `ruby`, `sapphire`, `emerald`)* |
| **Súng** | `ak`, `m4a1s`, `deagle`, `usp`, `glock` | AK-47, M4A1-S, Desert Eagle, USP-S, Glock-18 |
| **Dao** | `bfk`, `kara`, `m9`, `daggers`, `skelly` | Butterfly, Karambit, M9 Bayonet, Shadow Daggers, Skeleton |

---

## 2. Tra giá chi tiết từng bước với `/market`

Nếu bạn muốn lọc theo nhóm hoặc xem toàn bộ skin của một vũ khí, dùng `/market` và bấm **`Tab`** để nhảy qua từng ô:

1. **`type`** — Chọn nhóm (`Rifles`, `Pistols`, `Knives`, `Gloves`, `Cases & Capsules`, `Stickers`...)
2. **`weapon`** — Chọn vũ khí hoặc nhóm item (tự lọc theo `type` bạn vừa chọn)
3. **`skin`** — Chọn tên skin (ví dụ `Redline`, `Doppler - Phase 2`, `Gamma Doppler - Emerald`...)
4. **`wear`** — Chọn độ mòn *(có thể bỏ qua nếu là Case, Sticker, Agent...)*
5. **`variant`** — Chọn `Normal`, `StatTrak™` hoặc `Souvenir`

### Đọc kết quả giá
- **CSFloat**: Giá **Thấp nhất** và **Trung bình 7 ngày** tính bằng **USD + VND**.
- **Buff163**: Giá **Thấp nhất** và **Trung bình 7 ngày** tính bằng **Tệ (¥) + VND**.
- Bấm trực tiếp vào chữ **CSFloat** hoặc **Buff163** để mở thẳng trang mua bán của món đồ đó.

---

## 3. Tra thông tin player với `/steam`

Kiểm tra nhanh hồ sơ CS2 của bất kỳ người chơi nào bằng 1 lệnh duy nhất:

```text
/steam player id:https://steamcommunity.com/id/officials1mple
/steam player id:officials1mple
/steam player id:76561198034202275
/steam player id:A4DJY-RYNE
```

**Hỗ trợ mọi kiểu nhập:**
- **Link Steam Profile** (`/id/...` hoặc `/profiles/...`)
- **Custom ID** (`officials1mple`)
- **Steam64 ID** (`7656119...`)
- **CS2 Friend Code** (`XXXXX-XXXX`)

**Thông tin hiển thị:**
- **Steam Profile**: Steam64 ID, Friend code, ngày tạo tài khoản, giờ chơi CS2, tình trạng VAC / Game Ban / Trade Ban, link nhanh sang Steam, CSStats, Leetify.
- **Faceit CS2**: Nickname, Level, Elo, Region, số trận, Winrate, K/D, HS%.
- **Premier & Leetify**: Premier Rating, Leetify Rating, Winrate, Aim / Positioning / Utility, HS%, Time to Damage.

### Liên kết và thông báo

- Dùng `/steam link` để liên kết hoặc gỡ tài khoản. Mỗi Discord liên kết với một Steam và mỗi Steam chỉ liên kết với một Discord. Steam64, vanity, URL và friend code cùng trỏ về một hồ sơ được tính là cùng tài khoản. Liên kết không chứng minh quyền sở hữu Steam.
- Dùng `/steam-me` để xem hồ sơ của bạn. Khi xem người khác qua `/steam user member:@user` hoặc `/steam player id:...` với một liên kết duy nhất, bot hiển thị **@B vừa đi stalk @A 👀**. Chỉ A được ping. Không tự ping khi tra bản thân.
- Điểm Premier ưu tiên CS2 GC, sau đó là Leetify. Tài khoản tra cứu tự duyệt lời mời đến khi tra người gửi và theo lịch 5 phút.

## 4. Loadout và cẩm nang

- `/loadout add` tự tạo bộ cá nhân khi thêm món đầu tiên. Dùng `/loadout view`, `edit`, `remove` hoặc `delete` để quản lý. Xem bộ người khác bằng `/loadout-view`.
- `/loadout-custom` xem bộ đặt tên. Chỉ admin dùng `/loadout-custom-set`.
- `/guide` mở hướng dẫn CS2 và Steam. `/chodoi` lấy link cộng đồng. `/berry-help` liệt kê ví dụ và alias.

## Ghi chú cho người phát triển

TypeScript chạy trên Cloudflare Workers. Xem src/index.ts cho HTTP interaction và cron, src/commands.ts cho schema lệnh, src/steam-bindings.ts cho quyền liên kết và thông báo. KV lưu catalog. D1 lưu bộ vật phẩm, liên kết và trạng thái gia hạn Steam. Thư mục migrations chứa cấu trúc dữ liệu. Trước 0004 cần kiểm tra trùng steam64_id, giữ nguyên bản ghi cũ để chủ tài khoản xử lý. Không chạy lại 0002 trên dữ liệu đã gộp.

Dùng Node 22, npm install, npm run typecheck, npm test và npx wrangler deploy --dry-run. Workflow main kiểm thử rồi deploy Worker và đăng ký lệnh. Cấu hình các tên trong Env tại src/types.ts bằng Workers Secrets, cấu hình CI bằng GitHub Actions Secrets. Không commit khóa, token, bản sao D1, tài liệu vận hành riêng hoặc dữ liệu người dùng.
