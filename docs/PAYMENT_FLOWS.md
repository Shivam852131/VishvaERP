# Vishva ERP — Payment Architecture & Revenue Separation

## Strict Separation of Ledgers

```mermaid
flowchart TD
    subgraph VishvaPlatform["Vishva ERP Platform Revenue"]
        CA[College Admin] -->|Pays Subscription| P_ORD[Platform Order Creation]
        P_ORD -->|Razorpay Gateway| P_WEBHOOK[Platform Webhook]
        P_WEBHOOK -->|Verify Signature & Entitle| P_LEDGER[Vishva Subscription Ledger]
    end

    subgraph CollegeLedger["College Student Fee Revenue"]
        ST[Student / Parent] -->|Pays Student Fee| C_ORD[College Order Creation]
        C_ORD -->|College Gateway| C_WEBHOOK[College Webhook]
        C_WEBHOOK -->|Verify Signature & Receipt| C_LEDGER[College Student Fee Ledger]
    end
```

## Current Implementation State
1. **Mobile Platform (`vishva erp app`)**:
   - Implemented in Phase 9 (`routes/payment-config.js`, `routes/college-payments.js`, `routes/admin-payments.js`).
   - Each college stores its own Razorpay Key ID and AES-256-GCM encrypted Key Secret in `payment_configs`.
   - Subscriptions run exclusively against `PLATFORM_RAZORPAY_KEY_ID`.
2. **Web Platform (`vishva erp`)**:
   - Currently uses a single global key pair (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`) for both student fees and SaaS subscriptions.
   - **Remediation Required**: Port the encrypted multi-college `payment_configs` service from the mobile backend to the web backend so student fee payments route to college-owned merchant accounts.
