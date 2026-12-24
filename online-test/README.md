# অনলাইন টেস্ট সাইট (ফ্রি)

মোবাইল বা যেকোনো কম্পিউটার থেকে ERP খুলে দেখার জন্য। **আসল ফ্যাক্টরির ডাটা এখানে রাখবেন না।**

## একবার সেট করা
1. [neon.com](https://neon.com) খুলে GitHub দিয়ে সাইন ইন করুন। নতুন project বানান, region **Singapore**। **Connect** চাপলে `postgresql://` দিয়ে শুরু একটা লেখা আসবে, সেটা কপি করুন।
2. [এই লিংক](https://render.com/deploy?repo=https://github.com/shamimusfba-design/NFL-Pulse-ERP-FULL) খুলে GitHub দিয়ে সাইন ইন করুন।
3. `DATABASE_URL` ঘরে Neon-এর লেখাটা বসান। `SEED_PASSWORD` ঘরে নিজের পছন্দের পাসওয়ার্ড দিন (কমপক্ষে ৮ অক্ষর)।
4. **Apply** চাপুন। তৈরি হলে `nfl-erp-test` সার্ভিসের পাতায় ঠিকানা দেখাবে।
5. লগইন: `admin@nfl.local`, আর আপনার দেওয়া পাসওয়ার্ড।

`DATABASE_URL` আর পাসওয়ার্ড শুধু Render-এর ঘরে লিখবেন, চ্যাটে বা GitHub-এ নয়।

## জানা দরকার
- ১৫ মিনিট কেউ না ঢুকলে সাইট ঘুমিয়ে যায়। পরেরবার খুলতে ১-২ মিনিট লাগতে পারে।
- `main`-এ নতুন কাজ merge হলে সাইট নিজে আপডেট হয়।
- আপলোড করা ছবি আর ফাইল সাইট ঘুমালে মুছে যায়। ডাটাবেসের তথ্য থাকে।

---

For IT: `render.yaml` describes the two services, `setup.mjs` runs the migrations and loads the first data in the API's build step. Every account gets `SEED_PASSWORD` when it is first created.
