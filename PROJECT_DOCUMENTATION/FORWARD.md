From Antigravity | 2026-12-31 06:08 (GMT+7)

### Tổng hợp thay đổi & dữ liệu mới phát sinh (31/12/2026)

1. **Dữ liệu tuyển thủ CS2 (`PROJECT_DOCUMENTATION/PRO.md`)**
   - Khởi tạo và mở rộng `PROJECT_DOCUMENTATION/PRO.md` lên **983 tuyển thủ đã xác minh** (**473 Pro** | **510 Semi-pro**).
   - Chuẩn hóa format 5 cột để tránh nhầm lẫn các Pro đang tụt top VRS thành Semi-pro:
     `pro alias | Team | Steam profile permanent (steamcommunity.com/profiles/steam64) | Liquipedia link | Pro/Semi-pro`
   - Commits trên `alisznlong/cs2-market-tracker` (`main`): `ce6e503`, `dcc6af8`, `c549d3b`, `7135dce`.

2. **Bảng tra cứu `src/proPlayers.ts` & Format `/steam` (`src/steam.ts`)**
   - Tạo `src/proPlayers.ts` (commit `6c9ce1c`) chứa lookup map 983 tuyển thủ (`Steam64 -> { alias, team, liqUrl, tier }`) trích xuất từ `PROJECT_DOCUMENTATION/PRO.md`.
   - Cập nhật `buildSteamEmbed` trong `src/steam.ts` (commit `dd9db6d`):
     - Bổ sung fallback từ `PRO_PLAYERS[steam64Id]`.
     - Khi tra cứu Pro hoặc Semi-pro, dòng tiêu đề trên cùng hiển thị theo format:
       `:steam: **[Tên Pro](link_steam) (Tên team hiện tại)** • Pro/Semi-pro :steam_blue: • [Liquipedia](link)`
       (Sử dụng custom emoji `<:steam:1584448785218805881>` và `<:steam_blue:1587948039153258558>`).
     - Loại bỏ dòng `• Team: ...` ở dưới mục **CS2**.

3. **Cập nhật parser & unit test (`src/pro-index.ts`, `tests/loadout.test.ts`)**
   - `src/pro-index.ts` (commit `44522db`): Cập nhật `parseProDirectory` để bỏ qua dòng thống kê `Tổng số tuyển thủ đã xác minh...` và hỗ trợ cả định dạng 4 cột lẫn 5 cột (bổ sung `tier?: "Pro" | "Semi-pro"` trong `ProInfo`).
   - `tests/loadout.test.ts` (commit `4295ddb`): Cập nhật assertion theo format tiêu đề mới `(Team)` và xác nhận không còn `Team: ` trong `fields[0]`.
   - **Lưu ý cho agent tiếp theo:** `src/pro-index.ts` và `tests/loadout.test.ts` được cập nhật trực tiếp qua GitHub API lên `main`; cần `git pull` nếu làm việc trên bản clone local chưa đồng bộ. Toàn bộ thông tin cấu hình/secret vẫn lưu tại `PROJECT_DOCUMENTATION/SECRET.MD` (không đưa vào tài liệu chia sẻ).

4. **Trạng thái CI/CD & Production**
   - GitHub Actions run `52857806481` (commit `4295ddb2f7f375d65499cf4fd7ac523f6c25f348`) đã chạy thành công (`completed / success`) cả 4 bước: `Typecheck`, `Test loadouts`, `Deploy to Cloudflare Workers`, và `Register global Discord commands`.

----

From ChatGPT | 2026-12-31 08:40 (GMT+7)

### Quy ước bàn giao chung

- Đọc PROJECT_DOCUMENTATION/FORWARD.md khi bắt đầu. Chỉ nối mục mới ở cuối theo mẫu From tên agent | thời gian export (GMT+7), nội dung và dòng ----. Giữ nguyên mọi dòng đã có. Trước khi đồng bộ, đối chiếu cả GitHub và local để không ghi đè phần mới của người khác.
- Ghi thay đổi, dữ liệu phát sinh, cách kiểm thử và phần chưa xác nhận. Repo public nên không ghi giá trị secret, token, dữ liệu đăng nhập hay ID của người dùng thử. SECRET.MD vẫn chỉ ở local.

### Đối chiếu dự án và cập nhật từ phiên trước

- So với main e3f8e45, 40 file trùng nội dung sau chuẩn hóa xuống dòng. README.md ở root chỉ có trên GitHub, FORWARD.md ban đầu chỉ có local. Giữ tài liệu vận hành local riêng. Chỉ cho phép PRO.md và FORWARD.md trong PROJECT_DOCUMENTATION lên GitHub.
- Cập nhật cho ghi chú Antigravity phía trên. Bản e3f8e45 đã gỡ src/proPlayers.ts sau khi đối chiếu đủ 983 hồ sơ và đã dọn 10 khóa KV cũ. PRO.md là nguồn danh sách tự động duy nhất, gồm 473 Pro và 510 Semi-pro. Đọc theo Steam64, dùng cột thứ năm để chọn tích xanh và vai trò. Giữ tùy chỉnh admin trong D1. Lệnh npm run sync:pro tải file từ GitHub về local, không tự ghi đè nếu có khác biệt.
- Các tính năng Steam đã có gồm inventory OpenSkin cache 24 giờ, Premier màu theo mốc, tên viết hoa kèm liên kết, Team trong ngoặc, tích vàng chủ bot, tích cam VIP, xác minh thủ công và Liquipedia trên dòng tiêu đề. Lệnh /steam verify-list chỉ phản hồi riêng cho admin. Không tự đồng bộ FTP.

### Sửa Premier trong src/rank.ts

- Đọc hết hồ sơ cùng tài khoản trong gói 9128, chỉ nhận rank_type_id 11 và điểm dương. Nếu thiếu account_id ngoài, phải khớp ID trong ranking. Không dùng điểm của tài khoản khác.
- Khi đã xác nhận bạn bè và chưa có điểm, gửi lại 9127 một lần sau 2,2 giây. Chờ đọc hết gói đang xử lý khi socket đóng. Kết nối lại tối đa một lần nếu socket ngắt trong 7 giây đầu, không đăng nhập lại khi Steam từ chối phiên. Không cache điểm. Leetify vẫn là dự phòng khi không nhận được điểm GC.
- TypeScript, 22/22 kiểm thử và Wrangler dry-run đạt. Đã thử phiên Steam thật trước và sau sửa với tài khoản được báo lỗi, cả hai lần đều có quan hệ 3 và điểm Premier. Chưa tái hiện được lỗi gián đoạn trên Discord. Có kiểm thử mô phỏng mất kết nối, phản hồi thiếu điểm và dữ liệu đến sát lúc đóng socket.

----

From ChatGPT | 2026-12-31 08:50 (GMT+7)

### Logo CSTracker

- Đã chuyển https://cstracker.gg/favicon.svg thành PNG 128 × 128 ở PROJECT_DOCUMENTATION/cstracker.png (local), tải lên Discord dưới dạng <:cstracker:1588011289500717086>.
- src/steam.ts dùng logo ở đầu mục CSTracker cho cả hai trường hợp có và thiếu dữ liệu. Giữ link hồ sơ và số trận. Đã kiểm thử trong tests/loadout.test.ts, TypeScript và Wrangler dry-run đạt.

----

From ChatGPT | 2026-12-31 08:57 (GMT+7)

### Tiêu đề và logo liên kết Steam

- Chuyển https://csst.at/assets/favicon.svg sang PROJECT_DOCUMENTATION/csstat.png 128×128 local. Discord dùng <:csst_at:1588012980547887275> và <:csstats_gg:1588012983542612131> từ csstats.png do chủ dự án cung cấp.
- src/steam.ts dùng tiêu đề ## cho hồ sơ Steam và Pro. Các link đều có logo bên trái theo thứ tự FACEIT (nếu có), csst.at (.rip), CSStats.gg, Leetify, cstracker. Giữ URL động theo người được tra. Đồng bộ nhãn trong /berry-help.
- TypeScript, 22/22 kiểm thử và Wrangler dry-run đạt.

----

From ChatGPT | 2026-12-31 09:00 (GMT+7)

Bỏ header ## trên dòng tên Steam và Pro vì gây lỗi hiển thị icon. Giữ tên in đậm có link, đội, huy hiệu, Liquipedia và toàn bộ logo dịch vụ. Đã kiểm thử tiêu đề ở cả hai loại hồ sơ.

----

From ChatGPT | 2026-12-31 09:06 (GMT+7)

Đổi tiêu đề /steam và /steam-me sang header ### với emoji Steam mới <:steam:1588010620425605312> do chủ bot cung cấp. Giữ tên đội, liên kết, vai trò và huy hiệu. Đã kiểm tra emoji trên Discord và chạy bộ kiểm thử.

----

From ChatGPT | 2026-12-31 09:27 (GMT+7)

Thêm CSRep (csteam) trỏ đến https://csrep.gg/player/<steam64>. Chuyển https://static.csrep.gg/assets/logo.webp sang PROJECT_DOCUMENTATION/csrep.png (local), emoji <:csrep:1588020541305004093>. Thứ tự link trong /steam và /steam-me là FACEIT (nếu có) • CSStats.gg • Leetify • CSRep (csteam) • csst.at (.rip) • cstracker. Đã cập nhật /berry-help và kiểm thử hai trường hợp có và không có FACEIT.

----

From ChatGPT | 2027-01-01 14:49 (GMT+7)

### Bàn giao cấu hình

- Mã bot tại 98b389b, Worker a51abb7b-9a7d-4cc4-8cd4-771181747b9e. Không thay đổi mã chạy, không đổi key hoặc cấu hình dịch vụ.
- Đọc PROJECT_DOCUMENTATION/23_CONFIGURATION_HANDOFF.md tại máy dự án. SECRET.MD là bản rõ riêng của chủ dự án. Kho DPAPI đã bổ sung STEAM_PROFILE_OWNER_ID. 16 mục được đối chiếu bằng giải mã trong bộ nhớ, kèm 3 thông số FTP và 7 dòng định danh.
- Đối chiếu được tên của 12 secret và hai biến công khai trên Worker. GitHub Actions không cho liệt kê secret/variable bằng quyền hiện tại, dùng hai workflow làm danh mục. Không suy diễn token local còn hiệu lực chỉ vì có tên trên dịch vụ.
- Gói --context gồm tài liệu, cấu hình và công cụ khôi phục. Không chứa bản xuất D1, KV, thư mục EXPORT, node_modules hay cache Wrangler. Không tự động đồng bộ FTP. Không đưa giá trị bí mật, khóa giải mã hay gói sao lưu lên GitHub công khai.

----
