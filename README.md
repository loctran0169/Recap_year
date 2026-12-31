# travel-recap: làm video hành trình du lịch

Web dựng 2026-12-31, chạy trên máy hoặc bản tĩnh trên Netlify, làm theo kiểu mult.dev: chọn các điểm đã đi và phương tiện, web dựng thành phim trên quả địa cầu rồi xuất MP4.

## Chạy

Bấm đúp `Mo web.command`, hoặc:

```sh
npm install && npm start    # http://localhost:8799
```

Nên dùng Google Chrome (cần WebGL và bộ nén video WebCodecs). Phải có mạng để tải bản đồ. `[đã chạy]` trên MacBook M2 Pro, 2026-12-31.

## Đưa lên mạng

Bản công khai: https://recap-year.netlify.app `[đã chạy]` 2026-12-31 (mở và xuất video bằng Chrome). Site đã nối với repo này (cấu hình ở `netlify.toml`), nhưng push `main` chỉ tự đăng khi app Netlify trên GitHub được cấp quyền đọc repo `[chưa chạy được]`. Đăng tay: `npm run build && netlify deploy --prod --no-build --dir dist --site 58f3be4f-5d76-474e-b9cf-db378746d4a1`. Không có server: video dựng và nén ngay trong trình duyệt người xem. Trang gửi header noindex nên không lên Google.

## Có gì

- Thêm điểm bằng ô tìm kiếm (nhấn Enter để tìm theo tên tiếng Việt như "Thượng Hải"), dán toạ độ `10.35, 107.08`, hoặc bấm thẳng lên bản đồ.
- 8 phương tiện: máy bay, xe máy, ô tô, xe khách, tàu hoả, tàu thuyền, xe đạp, đi bộ. Xe cộ đi theo đường bộ thật và tính km theo đường đó; tàu hoả và tàu thuyền vẽ đường thẳng vì không có nguồn đường ray, đường biển.
- Khung 16:9, 9:16, 4:5, 1:1; bản đồ vệ tinh, tối, sáng; chữ Việt hoặc Anh; nhạc nền; 1080p, 2K, 4K; 30 hoặc 60 khung/giây.
- Hành trình tự lưu trong trình duyệt. Muốn mang sang máy khác: Khác → Lưu hành trình ra file. File nhạc không được lưu, mở lại trang thì chọn lại.
- Chạy trên máy: video xuất ra nằm ở `videos/` (không đưa vào git). Bản trên mạng: bấm Tải về.
- `hanh-trinh/recap-2026.json`: hành trình 2026, mở bằng Khác → Mở file hành trình.

## Dữ liệu lấy từ đâu

| Việc | Nguồn | Ghi chú |
|---|---|---|
| Ảnh vệ tinh | Esri World Imagery | Bắt buộc ghi nguồn, nên có dòng chữ nhỏ ở góc video |
| Nền tối, sáng | OpenFreeMap | Như trên |
| Biên giới, tô màu nước | Natural Earth 10m, bản góc nhìn Việt Nam | `public/data/countries.json`, dựng lại bằng `scripts/build-countries.mjs` |
| Tìm địa điểm | Photon, Nominatim | Tên địa điểm gõ vào được gửi tới các máy chủ này |
| Đường bộ | OSRM, routing.openstreetmap.de | Toạ độ hai đầu chặng được gửi đi |

Không cần khoá API nào. Đây là dịch vụ công cộng miễn phí, hợp với vài người dùng; đông người thì phải đổi sang nguồn có đăng ký, và xem lại điều khoản ảnh vệ tinh của Esri.

## Code

- `scripts/build.mjs`: chép `public/` và các file thư viện cần dùng vào `dist/`.
- `server.js`: server tĩnh, chỉ nghe `127.0.0.1`, thêm việc lưu video vào `videos/`.
- `public/js/timeline.js`: đổi hành trình thành kịch bản theo thời gian (lúc đi, lúc tới, camera).
- `public/js/scene.js`: vẽ một khung hình tại thời điểm `t`. Mọi thứ chỉ phụ thuộc `t` nên xem thử và xuất ra giống nhau.
- `public/js/vehicles.js`: mô hình 3D dựng bằng code; xem cả 8 mẫu ở `/models.html`.
- `public/js/exporter.js`: vẽ từng khung, chờ bản đồ tải đủ, nén H.264 và nhạc thành MP4.
- `public/js/places.js`, `app.js`: tìm địa điểm, đường bộ, giao diện.
