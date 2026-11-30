# Vishva ERP — System Architecture

## Overview
Vishva ERP is a multi-college institution management SaaS platform designed for higher education colleges and universities.

## Architectural Architecture Model
The ecosystem comprises:
1. **Web Portal**: Responsive PWA hosted on Vercel at `https://vishvaerp.vercel.app`, built with modern HTML5/CSS3/JavaScript components and role-specific dashboard views.
2. **Mobile Application**: Cross-platform Android/iOS application built with React Native 0.81.5 and TypeScript (`vishva erp app/frontend`), packaged for Android release with native Jitsi and camera modules.
3. **Web Backend Service**: Node.js/Express service on Render (`vishva-erp`, port 5000) utilizing Mongoose 8.3.4 for object modeling.
4. **Mobile Backend Service**: Node.js/Express service on Render (`vishva-erp-backend`, port 8000) utilizing the native MongoDB 6.21.0 driver with Zod schemas.
5. **Data Tier**: MongoDB Atlas multi-tenant cluster.
6. **External Integrations**:
   - Video Conferencing: Jitsi Meet (`meet.jit.si`) public SFU and native SDK.
   - Payments: Razorpay (Platform subscriptions and institution fee accounts).
   - AI Engine: Google Gemini 3.8 Flash with multi-model failover chains and local fallback templates.
   - Communications: Twilio (WhatsApp alerts) and Firebase Cloud Messaging (push notifications).
