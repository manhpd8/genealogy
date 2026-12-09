# Genealogy Workers

Ứng dụng gia phả dùng Hono, TypeScript, HTML render phía Worker và Cloudflare D1. Phả đồ hỗ trợ xem tổ tiên, hậu duệ và đổi mức phóng. Các trang khác hỗ trợ tìm thành viên, quản lý quan hệ, tra xưng hô và xem ngày giỗ âm lịch.

## Kiểm tra và chạy local

Dùng Node.js 22.12 trở lên.

```sh
npm ci
npm run check
npm test
npm run build
npm run dev
```

D1 local cần được nạp từ bản phát triển riêng có schema tương thích trước khi mở ứng dụng. Có thể chạy `npm run db:seed` nếu đã đặt bản SQL phát triển ở `../data/genealogy-dev.sql`. Chỉ nạp một lần cho mỗi D1 local trống. Tệp dữ liệu, ảnh và thông tin xác thực được quản lý bên ngoài repo.

## Cloudflare Workers Builds

Dùng Worker riêng tên `genealogy-development`. Tạo D1 phát triển riêng và một ứng dụng Cloudflare Access cho hostname xem thử. Thiết lập Access trước khi deploy và giới hạn chính sách Allow cho người được phép xem.

Trong phần **Settings → Builds** của Worker, kết nối repo GitHub với cấu hình sau.

| Cài đặt | Giá trị |
| --- | --- |
| Production branch của Worker phát triển | `hono` |
| Root directory | `/` |
| Build command | `npm run check && npm test && npm run build:assets` |
| Deploy command | `npm run deploy:development` |

Tắt build các nhánh khác nếu chỉ muốn triển khai nhánh `hono`. Trong **Build variables**, đặt `GENEALOGY_DEV_D1_ID` là ID của D1 riêng tên `genealogy-development`, `ACCESS_HOST` là hostname đã được Access bảo vệ, `ACCESS_TEAM` là phần tên nhóm trước `.cloudflareaccess.com` và `ACCESS_AUD` là Audience của ứng dụng Access. Build kiểm tra các biến này trước khi chạy Wrangler. Khi có yêu cầu HTTP, Worker xác minh chữ ký, issuer, audience và thời hạn của JWT Access trước khi đọc D1. Các địa chỉ `workers.dev` và preview URL của Cloudflare bị tắt.

Nạp dữ liệu vào D1 development qua quy trình quản lý dữ liệu riêng sau khi cấu hình và kiểm tra quyền truy cập. Deploy qua Git chỉ gửi mã ứng dụng và tài nguyên tĩnh của giao diện.
