# Vishva ERP — Environment Variables Reference

> **Security Notice**: This document specifies variable names and functional purposes only. No credentials, tokens, or secret values appear in this document.

## 1. Web Backend (`vishva erp`)

| Variable Name | Purpose | Required in Prod |
| :--- | :--- | :---: |
| `NODE_ENV` | Runtime environment mode (`production` / `development`) | Yes |
| `PORT` | Local service port (default: `5000`) | Yes |
| `MONGO_URI` | MongoDB Atlas cluster connection string | Yes |
| `JWT_SECRET` | 48+ character random string for signing access JWTs | Yes |
| `JWT_REFRESH_SECRET` | Distinct 48+ character random string for signing refresh tokens | Yes |
| `JWT_EXPIRE` | Expiration window for access tokens (e.g., `7d`) | Yes |
| `FRONTEND_URL` | Allowed CORS origins and password-reset target URL | Yes |
| `GOOGLE_CLIENT_ID` | Google OAuth 2.0 Web Client ID for Google login | Yes |
| `SUPER_ADMIN_EMAIL` | Initial root Super Admin account email | Yes |
| `SUPER_ADMIN_PASSWORD` | Initial root Super Admin password | Yes |
| `GEMINI_API_KEY` | Google AI Studio key for Gemini 3.8 Flash inference | Optional |
| `OPENAI_API_KEY` | OpenAI API key for fallback inference | Optional |
| `EMAIL_HOST`, `EMAIL_PORT` | SMTP server host and port for notification emails | Optional |
| `EMAIL_USER`, `EMAIL_PASS` | SMTP authentication credentials | Optional |
| `EMAIL_FROM` | Sender display name and email address | Optional |
| `RAZORPAY_KEY_ID` | Platform Razorpay account Key ID | Yes |
| `RAZORPAY_KEY_SECRET` | Platform Razorpay account Key Secret | Yes |
| `RAZORPAY_WEBHOOK_SECRET` | Razorpay webhook signature verification secret | Optional |
| `TWILIO_ACCOUNT_SID` | Twilio Account SID for WhatsApp messaging | Optional |
| `TWILIO_AUTH_TOKEN` | Twilio Auth Token for WhatsApp API | Optional |
| `TWILIO_WHATSAPP_FROM` | Twilio WhatsApp business sender number | Optional |

## 2. Mobile Backend (`vishva erp app/backend`)

| Variable Name | Purpose | Required in Prod |
| :--- | :--- | :---: |
| `NODE_ENV` | Runtime environment mode | Yes |
| `PORT` | Local service port (default: `8000`) | Yes |
| `MONGODB_URI` | MongoDB cluster connection string | Yes |
| `MONGODB_DB` | Target database name (required in production) | Yes |
| `JWT_SECRET` | Random 64-byte hex string for signing JWTs | Yes |
| `JWT_EXPIRES_IN` | Token validity duration (e.g. `7d`) | Yes |
| `CORS_ORIGINS` | Comma-separated allowed origins (must not be empty in prod) | Yes |
| `MASTER_ENCRYPTION_KEY` | 32-byte hex key for AES-256-GCM encryption of college Razorpay secrets | Yes |
| `PLATFORM_RAZORPAY_KEY_ID` | Dedicated platform Razorpay key for SaaS subscriptions | Yes |
| `PLATFORM_RAZORPAY_KEY_SECRET` | Dedicated platform Razorpay secret for subscriptions | Yes |
| `PLATFORM_RAZORPAY_WEBHOOK_SECRET` | Platform subscription webhook signing secret | Yes |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary account cloud name for asset uploads | Optional |
| `CLOUDINARY_API_KEY` | Cloudinary API Key | Optional |
| `CLOUDINARY_API_SECRET` | Cloudinary API Secret | Optional |
| `GEMINI_API_KEY` | Gemini API key for free-tier model requests | Optional |
| `GEMINI_MODEL` | Primary model identifier (`gemini-3.8-flash`) | Optional |
| `GOOGLE_CLIENT_ID` | Google OAuth Client ID for mobile auth-code flow | Optional |
| `GOOGLE_CLIENT_SECRET` | Google OAuth Client Secret | Optional |
| `GOOGLE_REDIRECT_URI` | Backend callback redirect URI | Optional |
| `GOOGLE_APP_REDIRECT_URI` | Deep link returned to mobile app (`vishvaerp://auth`) | Optional |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL`| Service account email for Meet and Sheets automation | Optional |
| `GOOGLE_SERVICE_ACCOUNT_KEY` | Service account private key | Optional |
