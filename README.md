# کست‌یار

این مخزن شامل دو پروژهٔ مستقل است:

- [`castyar/`](castyar/README.md): فرانت React/Next.js، بک‌اند Go/Chi، دیتابیس اختصاصی، Redis و MinIO.
- [`identity-service/`](identity-service/README.md): کاربران مشترک، نشست‌ها و آواتار با gRPC، دیتابیس و Docker مستقل. این پوشه را می‌توان به پروژه یا مخزن دیگری منتقل کرد.

بک‌اند داخل همین مخزن به‌صورت سورس کامل قرار دارد و برای کلون کردن به submodule احتیاج نیست. ارتباط برنامه با سرویس کاربران فقط از طریق gRPC است.

## اجرا با Docker

از ریشهٔ همین مخزن، فایل تنظیمات هر پروژه را در صورت نبودن ایجاد کنید:

```powershell
if (!(Test-Path identity-service/.env)) { Copy-Item identity-service/.env.example identity-service/.env }
if (!(Test-Path castyar/backend/.env)) { Copy-Item castyar/backend/.env.example castyar/backend/.env }
cd identity-service
docker compose up -d --build --wait
cd ../castyar
docker compose up -d --build --wait
```

- فرانت: http://localhost:13000
- مدیریت دیتابیس برنامه: http://localhost:5050
- مدیریت کاربران و آواتار: http://localhost:15050
- RedisInsight: http://localhost:5540
- پنل فایل‌ها: http://localhost:19001

هر دو پروژه Compose، Dockerfile، تنظیمات و volumeهای جدا دارند. اطلاعات واقعی کاربران، فایل‌های `.env`، بکاپ‌ها و داده‌های volume در گیت قرار نمی‌گیرند. راهنمای انتقال داده‌های کاربران در [`TRANSFER.md`](identity-service/TRANSFER.md) است.

تست‌ها و ابزارهای اجرا در راهنمای هر پروژه آمده‌اند. گردش‌کارهای GitHub Actions ریشه، بررسی‌های هر دو پروژه را از مسیر درست اجرا می‌کنند؛ پوشه‌های داخلی `.github` نیز برای انتقال مستقل هر پروژه حفظ شده‌اند.

راهنمای نسخهٔ نصب‌شده روی اوبونتو، آدرس سایت و اتصال SSH به پنل‌های مدیریتی در [راهنمای سرور](castyar/deploy/README.md) آمده است.
