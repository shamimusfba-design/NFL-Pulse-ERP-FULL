# ফ্যাক্টরির লোকাল সার্ভার

একটা Windows কম্পিউটারে পুরো ERP (স্ক্রিন, API আর ডাটাবেস) চলে। অন্য PC আর স্টোরের TV একই নেটওয়ার্ক থেকে ব্রাউজারে খোলে।

## কী লাগবে
- Windows 10/11 বা Windows Server (2016 বা নতুন), 64-bit
- RAM 8 GB (16 GB হলে ভালো), খালি জায়গা অন্তত 10 GB, SSD হলে ভালো
- ইনস্টল আর আপডেটের সময় ইন্টারনেট। প্রতিদিন চালাতে ইন্টারনেট লাগে না।
- সার্ভার PC রাউটারে তার (LAN cable) দিয়ে লাগানো, সম্ভব হলে UPS সহ

## প্রথমবার ইনস্টল
1. GitHub থেকে **Code > Download ZIP** দিয়ে ফাইল নামান।
2. ZIP-এর উপর ডান-ক্লিক করে **Extract All** দিন।
3. ফোল্ডারের ভেতরে `INSTALL-NFL-ERP.bat` ডাবল-ক্লিক করুন। Windows অনুমতি চাইলে **Yes** দিন। "Windows protected your PC" দেখালে **More info > Run anyway**।
4. ইনস্টল শেষ হলে ঠিকানা দেখাবে, যেমন `http://192.168.0.50:3000`। অন্য PC আর TV-র ব্রাউজারে ওই ঠিকানা লিখুন।
5. সবার প্রথম পাসওয়ার্ড `C:\NFL-ERP\FIRST-LOGIN.txt` ফাইলে থাকবে। পুরো ফাইল কাউকে দেবেন না, যার যার পাসওয়ার্ড শুধু তাকে দিন।

PC চালু হলেই ERP নিজে চালু হয়, কাউকে Windows-এ লগইন করতে হয় না।

ঠিকানা যেন না বদলায়, সেজন্য রাউটারে সার্ভার PC-র IP ঠিক করে দিন (DHCP reservation)।

## আপডেট
নতুন ZIP নামিয়ে আবার `INSTALL-NFL-ERP.bat` চালান। ডাটা, ফাইল আর পাসওয়ার্ড থেকে যায়। নতুনটা চালু না হলে আগেরটা নিজে ফিরে আসে।

## `C:\NFL-ERP` ফোল্ডারের ফাইল

| ফাইল | কাজ |
|---|---|
| `BACKUP-NOW.bat` | এখনই ব্যাকআপ নেয় |
| `RESTORE-BACKUP.bat` | পুরোনো ব্যাকআপে ফিরে যায় |
| `RESET-ADMIN-PASSWORD.bat` | admin-এর নতুন পাসওয়ার্ড দেয় |
| `STATUS.bat` | ERP চলছে কিনা দেখায় |

## ব্যাকআপ
- দিনে একবার নিজে হয়: ডাটাবেস আর আপলোড করা সব ফাইল। ডাটাবেসের শেষ ৩০টা কপি `C:\NFL-ERP\backups`-এ থাকে।
- PC-তে আরেকটা ড্রাইভ (যেমন D:) থাকলে সেখানে দ্বিতীয় কপি যায়।
- D: আর C: প্রায়ই একই হার্ডডিস্ক। তাই সপ্তাহে অন্তত একবার `backups` ফোল্ডারটা USB বা অন্য PC-তে কপি করুন।

---

## For IT
- `local-server/server.mjs` starts PostgreSQL, the API and the web app, restarts what stops, and makes the backups. It runs at system start as the scheduled task **NFL Pulse ERP** under NETWORK SERVICE.
- Only port 3000 is open, and only to private network addresses. The API (4000) and PostgreSQL (5433) listen on 127.0.0.1. The screens use plain http, so keep the server off guest Wi-Fi.
- Settings, with generated passwords and keys: `C:\NFL-ERP\data\config.json` (`webPort`, `extraBackupFolders`, `keepBackups`). Restart the PC after a change; after a changed `webPort`, run the installer again for the firewall rule.
- Entries of NFL Live: save a read-only service account key (role Cloud Datastore Viewer) of its Firebase project as `C:\NFL-ERP\data\nfl-live-key.json` and restart. `nflLiveFrom` in `config.json` (such as `2027-01-01`) is the first day to read; without it, the first of the running month. The page NFL Live Data shows if it works.
- Logs: `C:\NFL-ERP\logs`. Compiled versions: `C:\NFL-ERP\versions`; the one in use is named in `current.txt`.
- An older development database (Docker, `START-NFL-PULSE.bat`) is not touched and not copied.
- `server.mjs` also runs on Linux with `NFL_PG_BIN` set to the PostgreSQL `bin` folder; there is no Linux installer.
- `smoke-test.mjs` checks a running test server from end to end. It changes data.
