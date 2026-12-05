# Kiểm thử E2E (Playwright) – Tabular Hub

Thư mục này chứa 4 kịch bản kiểm thử đầu cuối (`TC_36 → TC_39`) tương ứng với Chương 4 và file `docs/TabularHub_Blackbox_TestCases.xlsx`.

## Cách chạy

1. Khởi động toàn bộ hệ thống (PostgreSQL, Redis, MinIO, API, Worker, Client):
   ```powershell
   docker-compose up -d
   ```
2. Cài đặt Playwright (chỉ cần làm 1 lần):
   ```powershell
   cd e2e
   npm install
   npx playwright install chromium
   ```
3. Tạo JWT của tài khoản test và chạy kiểm thử:
   ```powershell
   $env:E2E_ACCESS_TOKEN = "<jwt_token>"
   npm test
   ```
4. Xem báo cáo HTML sau khi chạy:
   ```powershell
   npm run report
   ```
