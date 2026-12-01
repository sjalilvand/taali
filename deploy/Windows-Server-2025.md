# استقرار سامانه تعالی روی Windows Server 2025

Git for Windows، Python 3.12 نسخهٔ Windows x64 و Node.js 24 LTS را برای همهٔ کاربران نصب کنید. در نصب Python گزینه‌های **Install for all users** و **Add Python to PATH** را فعال کنید. Python باید برای حساب SYSTEM در دسترس باشد. اسکریپت نصب از Python Launcher یا `python.exe` نسخهٔ ۳٫۱۲ استفاده می‌کند. پس از نصب پیش‌نیازها یک پنجرهٔ PowerShell تازه باز کنید. [نصب‌کنندهٔ رسمی Python برای Windows x64](https://www.python.org/downloads/release/python-31210/) · [Node.js LTS](https://nodejs.org/en/download) فایل HTML پیوست را با یک مسیر محلی مانند `C:\Taali-Input\dashboard.html` روی سرور بگذارید. دستورات زیر را در Windows PowerShell با **Run as administrator** اجرا کنید.

اگر Python 3.12 نصب است، اسکریپت مسیر ثبت‌شده در رجیستری ویندوز را هم بررسی می‌کند. در صورت نیاز می‌توانید مسیر کامل فایل اجرایی را با `-PythonPath 'D:\Python312\python.exe'` به دستور نصب اضافه کنید.

## نصب از GitHub

```powershell
git clone --branch main https://github.com/sjalilvand/taali.git C:\Taali
Set-Location C:\Taali
```

در صورت استفاده از بستهٔ ZIP، آن را در `C:\Taali` استخراج کنید و از دستور دوم ادامه دهید. اسکریپت نصب پوشهٔ اختصاصی سامانه را به حساب SYSTEM و مدیران محلی محدود می‌کند.

## به‌روزرسانی نصب موجود

در PowerShell مدیر وارد `C:\Taali` شوید. ابتدا از پایگاه داده طبق بخش پشتیبان‌گیری نسخه بگیرید. اگر دادهٔ داشبورد قبلاً وارد شده است، در به‌روزرسانی نیازی به ارائهٔ فایل HTML نیست.

```powershell
Set-Location C:\Taali
git pull --ff-only origin main
if ($LASTEXITCODE -ne 0) { throw 'Git update failed.' }
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\deploy\Install-Taali.ps1
```

پس از بالا آمدن برنامه، صفحه را دوباره بارگیری کنید. داده‌ها و مستندات موجود در همان پایگاه داده می‌مانند. اطلاعات ارتباط شاخص برای مستندات قدیمی که بدون شاخص ثبت شده‌اند خالی می‌ماند.

## دسترسی از طریق شبکه روی پورت ۸۰۹۶

یک گواهی معتبر TLS و کلید خصوصی PEM در مسیر محلی سرور آماده کنید. کلید خصوصی باید برای SYSTEM قابل خواندن باشد و دسترسی خواندن آن به مدیران و SYSTEM محدود باشد. برای باز کردن مستقیم `https://130.185.73.157:8096` گواهی باید همین IP را در SAN داشته باشد. با گواهی دامنه، از نام همان دامنه استفاده کنید و رکورد DNS را به IP سرور اشاره دهید.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\deploy\Install-Taali.ps1 `
  -DashboardHtml 'C:\Taali-Input\dashboard.html' `
  -Certificate 'C:\Taali-Certs\fullchain.pem' `
  -PrivateKey 'C:\Taali-Certs\privkey.pem' `
  -AllowedRemoteAddress 'Any'
```

`Any` دسترسی از هر IP را در فایروال ویندوز مجاز می‌کند. در صورت محدود بودن مخاطبان، به‌جای آن IP یا محدودهٔ شبکهٔ مجاز را وارد کنید. اگر ارائه‌دهندهٔ سرور فایروال جداگانه دارد، TCP 8096 را آنجا هم برای همان کاربران مجاز کنید.

اسکریپت در نصب اول رمز مدیر را می‌پرسد. یک رمز قوی با دست‌کم ۱۶ نویسه تعیین کنید. برنامه با وظیفهٔ زمان‌بندی‌شدهٔ `Taali-8096` پس از راه‌اندازی مجدد ویندوز اجرا می‌شود. برای بررسی از دستگاه دیگر، نشانی HTTPS را با IP یا نام دامنهٔ منطبق با گواهی باز کنید و سپس وارد داشبورد شوید.

### تشخیص علت دسترسی بیرونی

در سرور، `Get-NetTCPConnection -LocalPort 8096 -State Listen` را اجرا کنید. در نصب محلی، برنامه روی `127.0.0.1` گوش می‌دهد. پس از نصب با TLS باید روی `0.0.0.0` گوش بدهد. اتصال بیرونی از HTTPS استفاده می‌کند. در دستگاهی خارج از سرور اجرا کنید.

```powershell
Test-NetConnection 130.185.73.157 -Port 8096
```

اگر روی سرور شنود روی `0.0.0.0` برقرار است و آزمون خارجی ناموفق است، محدودهٔ IP مجاز در فایروال ویندوز، فایروال ارائه‌دهنده و نگاشت IP عمومی به سرور را بررسی کنید. اگر آزمون TCP موفق است ولی مرورگر خطای گواهی دارد، نام دامنه یا IP نشانی و زنجیرهٔ گواهی را بررسی کنید.

## دسترسی بیرونی HTTP بدون گواهی

```powershell
Set-Location C:\Taali
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\deploy\Install-Taali.ps1 `
  -AllowHttp -AllowedRemoteAddress 'Any'
```

این حالت روی `0.0.0.0:8096` گوش می‌دهد و نشانی بیرونی `http://130.185.73.157:8096/` خواهد بود. برای محدود کردن دسترسی، به‌جای `Any`، IP عمومی یا محدودهٔ شبکهٔ کاربران را وارد کنید. HTTP رمز ورود و مستندات را در مسیر شبکه رمزگذاری نمی‌کند. برای تغییر دوباره به HTTPS، دستور نصب با گواهی و کلید را اجرا کنید. به‌روزرسانی عادی برنامه حالت شبکهٔ فعلی را حفظ می‌کند.

## آزمایش محلی پیش از آماده شدن گواهی

برای اولین نصب، از این دستور استفاده کنید. در این حالت سامانه فقط از داخل سرور در دسترس است و قاعدهٔ ورودی برای فایروال ایجاد نمی‌شود.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\deploy\Install-Taali.ps1 `
  -DashboardHtml 'C:\Taali-Input\dashboard.html'
Invoke-RestMethod http://127.0.0.1:8096/api/health
```

نشانی `http://127.0.0.1:8096` را روی خود سرور باز کنید. پس از تهیهٔ گواهی، دستور بخش HTTPS را اجرا کنید.

## بررسی وضعیت و پشتیبان‌گیری

```powershell
Get-ScheduledTask -TaskName 'Taali-8096'
Get-ScheduledTaskInfo -TaskName 'Taali-8096'
Get-Content 'C:\Taali\data\server.log' -Tail 30
```

همهٔ مستندات و سوابق در `data\taali.sqlite3` هستند. برای بکاپ سازگار در حین اجرا از API پشتیبان‌گیری SQLite استفاده کنید.

```powershell
New-Item -ItemType Directory -Force C:\Taali-Backup | Out-Null
icacls.exe 'C:\Taali-Backup' /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F'
$env:TAALI_BACKUP = "C:\Taali-Backup\taali-$(Get-Date -Format yyyyMMdd-HHmmss).sqlite3"
.\.venv\Scripts\python.exe -c "import os, sqlite3; source=sqlite3.connect('file:data/taali.sqlite3?mode=ro', uri=True); target=sqlite3.connect(os.environ['TAALI_BACKUP']); source.backup(target); target.close(); source.close()"
Remove-Item Env:\TAALI_BACKUP
```

برای به‌روزرسانی، بکاپ بگیرید، `git pull --ff-only origin main` اجرا کنید و اسکریپت نصب را دوباره اجرا کنید. فایل تنظیمات، داده‌ها و مسیرهای گواهی موجود حفظ می‌شوند. برای تمدید گواهی پس از جایگزینی فایل‌ها، وظیفه را با `Stop-ScheduledTask` و سپس `Start-ScheduledTask` راه‌اندازی مجدد کنید.
