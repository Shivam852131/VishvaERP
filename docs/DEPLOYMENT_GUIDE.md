# Vishva ERP — Deployment Guide & DevOps Architecture

## 1. Production Topology Overview

| Component | Host / Provider | Ingress URL | Runtime / Technology |
| :--- | :--- | :--- | :--- |
| **Web Frontend** | Vercel Edge CDN | `https://vishvaerp.vercel.app` | Vanilla HTML5 / CSS3 / JavaScript PWA |
| **Web Backend** | Render Web Service | `https://vishvaerp.onrender.com` | Node.js >= 18, Express 4.18, Mongoose ODM |
| **Mobile Backend** | Render Web Service | `https://vishva-erp-app.onrender.com`| Node.js >= 18, Express 4.21, Native MongoDB |
| **Mobile Client** | Android APK / AAB | Google Play / Direct Distribution | React Native 0.81.5, Expo SDK |
| **Database** | MongoDB Atlas | Multi-region Replica Set | MongoDB 6.x / 7.x |

```mermaid
flowchart LR
    subgraph Clients
        W[Web Browser]
        M[Mobile Android]
    end

    subgraph CDN["Vercel Edge"]
        V[vishvaerp.vercel.app]
    end

    subgraph Render["Render Cloud"]
        WB[Web Backend Service\nport 5000]
        MB[Mobile Backend Service\nport 8000]
    end

    subgraph Database["MongoDB Atlas"]
        DB[(Shared DB Cluster)]
    end

    W --> V
    V -->|API Proxy| WB
    M --> MB
    WB --> DB
    MB --> DB
```

---

## 2. Web Deployment Pipeline (Vercel & Render)

### 2.1 Vercel Static Frontend
- Configuration: `vishva erp/frontend/vercel.json`
- Rewrite rules route `/api/:path*`, `/uploads/:path*`, and `/socket.io/:path*` directly to `https://vishvaerp.onrender.com`.
- Strict HTTP security headers enforced (`X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, Content Security Policy).

### 2.2 Render Web Backend
- Build Command: `npm install`
- Start Command: `node backend/server.js`
- Required Environment Variables:
  - `MONGO_URI`: Atlas connection string
  - `JWT_SECRET`: High-entropy access token key
  - `JWT_REFRESH_SECRET`: Refresh token key
  - `PAYMENT_ENCRYPTION_KEY`: 32+ character key for AES-256-GCM college payment credentials

---

## 3. Mobile Deployment Pipeline (React Native & Render)

### 3.1 Render Mobile Backend
- Build Command: `npm install`
- Start Command: `node src/server.js`
- Required Environment Variables:
  - `DATABASE_URL`: Atlas connection string
  - `JWT_SECRET`: JWT signing secret
  - `PLATFORM_RAZORPAY_KEY_ID`: Platform billing key
  - `PLATFORM_RAZORPAY_KEY_SECRET`: Platform billing secret

### 3.2 React Native Android Release Build
To generate production release APK and Android App Bundle (AAB):
```bash
cd "vishva erp app/frontend/android"
./gradlew assembleProductionRelease
./gradlew bundleProductionRelease
```
Outputs:
- APK: `android/app/build/outputs/apk/production/release/app-production-release.apk`
- AAB: `android/app/build/outputs/bundle/productionRelease/app-production-release.aab`

---

## 4. Health Checks & Verification Commands
- Web Backend Health: `curl -I https://vishvaerp.onrender.com/health`
- Mobile Backend Health: `curl -I https://vishva-erp-app.onrender.com/health`
- Web Static Ping: `curl -I https://vishvaerp.vercel.app`
