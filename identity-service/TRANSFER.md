# انتقال سرویس کاربران

این پوشه یک پروژهٔ کامل و مستقل است: `go.mod`، سورس Go، قرارداد Protobuf، Dockerfile، Compose، migrationها، ابزارهای اجرا و تنظیمات خودش را دارد. برای build یا اجرا به فایل‌های پروژهٔ مصرف‌کننده احتیاجی ندارد.

از داخل همین پوشه اجرا کنید:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/start.ps1
```

در Docker Desktop گروه `castyar-identity` و ایمیج `castyar-identity:dev` متعلق به همین سرویس است. پنل کاربران روی http://localhost:15050 است و اطلاعات ورود در `.env` همین پوشه قرار دارد.

اپلیکیشن مصرف‌کننده فقط به آدرس gRPC، شناسهٔ سرویس و کلید دسترسی نیاز دارد. برای اتصال روی همان Docker، به شبکهٔ خارجی `castyar-identity-rpc` وصل شود و از `identity-api:50051` استفاده کند. هر مصرف‌کننده باید توکن جداگانه‌ای در `IDENTITY_CLIENT_TOKENS` داشته باشد. قرارداد قابل تولید برای زبان‌های مختلف در `api/identity/v1/identity.proto` و نمونهٔ Go در `examples/client` قرار دارد.

جابجایی همین پوشه روی همین سیستم Docker، کاربران را جابجا یا پاک نمی‌کند: داده در volume مستقل `castyar-identity_identity-postgres-data` است و همان پروژهٔ Compose دوباره از آن استفاده می‌کند. نام پروژه و volume را برای ادامهٔ استفاده از همین داده تغییر ندهید.

برای انتقال به یک سیستم دیگر، کپی سورس به‌تنهایی داده‌های volume را منتقل نمی‌کند. پیش از انتقال از دیتابیس کاربران نسخهٔ پشتیبان بگیرید:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/backup.ps1
```

فایل dump در `artifacts/backups` ساخته می‌شود. روی سیستم جدید، تنظیمات `.env` را منتقل کنید و ابتدا فقط دیتابیس و Redis را بالا بیاورید:

```powershell
docker compose up -d --wait identity-postgres identity-redis
docker compose cp artifacts/backups/identity-YYYYMMDD-HHMMSS.dump identity-postgres:/tmp/identity-transfer.dump
docker compose exec identity-postgres sh -c 'pg_restore --exit-on-error --no-owner --no-acl -U "$POSTGRES_USER" -d "$POSTGRES_DB" /tmp/identity-transfer.dump'
docker compose exec identity-postgres rm -f /tmp/identity-transfer.dump
docker compose up -d --build --wait
```

این بازیابی برای دیتابیس خالیِ سیستم جدید است؛ روی دیتابیس موجود اجرا نشود. رمزها به شکل هش و کاربران با همان UUID باقی می‌مانند. برای استفادهٔ چند پروژه از همان کاربران، همه را به یک سرویس کاربران متصل کنید؛ نیازی به کپی دیتابیس برای هر پروژه نیست.

آواتار نیز همراه کاربران در جدول `avatar` همین دیتابیس ذخیره می‌شود و در بکاپ قرار دارد. سرویس مستقل gRPC آن `identity.v1.AvatarService` است؛ پروژهٔ مصرف‌کننده فقط قرارداد آن را تولید و با توکن سرویس متصل می‌شود. برای انتقال عکس پروفایل نیازی به MinIO یا فایل‌های پروژهٔ کست‌یار نیست. گالری و تصاویر تخصص متعلق به پروژهٔ مصرف‌کننده باقی می‌مانند.
