# Vishva ERP — Actual Architecture (Evidence-Based)

```mermaid
flowchart TD
    subgraph Clients["Clients Layer"]
        W[Web Browser Client\nvishvaerp.vercel.app\nHTML5/CSS3/Vanilla JS PWA]
        M[Android / iOS Client\nVishva ERP App v4.0.2\nReact Native 0.81.5 + TS]
    end

    subgraph WebEdge["Web Ingress (Vercel)"]
        V[Vercel Edge Gateway\nRewrites /api, /uploads, /socket.io]
    end

    subgraph Backends["Render Deployments"]
        WB[Web Backend Service\n'vishva-erp' on Render (Port 5000)\nExpress 4.18 + Mongoose ODM]
        MB[Mobile Backend Service\n'vishva-erp-backend' on Render (Port 8000)\nExpress 4.21 + Raw MongoDB Driver]
    end

    subgraph Data["Database Layer"]
        DB1[(MongoDB Atlas\nWeb Schema: Mongoose Models\nHostel, Room, Attendance, Fee)]
        DB2[(MongoDB Atlas\nMobile Schema: Raw Collections\nhostels, hostel_allocations, courses=subjects)]
    end

    subgraph External["External Integrations"]
        J[Jitsi Meet Public SFU\nmeet.jit.si iframe & RN SDK]
        G_AI[Google Gemini / OpenAI / Groq\nDirect LLM Prompt Inference]
        RZP_WEB[Single Global Razorpay\nWeb Subscriptions + Fees]
        RZP_MOB[Multi-College Razorpay AES-256\nCollege Accounts + Platform Gateway]
        G_WS[Google Workspace API\nOAuth2 + Meet/Sheets SA]
        TW[Twilio / Firebase\nWhatsApp & Push Notifications]
    end

    W -->|Static Assets + Page Routes| V
    V -->|Proxy /api/*, /socket.io/*| WB
    M -->|HTTPS /api/*, WSS /socket.io| MB

    WB -->|Mongoose Connection| DB1
    MB -->|MongoClient ConnectionPool| DB2

    WB --> J
    MB --> J
    WB --> G_AI
    MB --> G_AI
    WB --> RZP_WEB
    MB --> RZP_MOB
    MB --> G_WS
    WB --> TW
    MB --> TW
```

## Physical Deployment Topology
- **Web Frontend**: Hosted on Vercel at `vishvaerp.vercel.app`, routing API requests to Render backend.
- **Web Backend**: Hosted on Render as `vishva-erp` service at `vishvaerp.onrender.com`.
- **Mobile Backend**: Hosted on Render as `vishva-erp-backend` service at `vishva-erp-app.onrender.com`.
- **Mobile Frontend**: React Native Android APK/AAB compiled with native modules.
