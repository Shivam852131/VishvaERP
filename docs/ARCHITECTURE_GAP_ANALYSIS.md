# Vishva ERP — Architecture Gap Analysis

This document identifies discrepancies between target design requirements and actual code evidence across both codebases:

| Area | Target Specification | Actual Implementation | Gap Analysis & Risk |
| :--- | :--- | :--- | :--- |
| **Backend Services** | Unified backend or shared domain contracts | Two disparate Express backends (`vishva erp` and `vishva erp app`) on Render | **High**: Business logic, schemas, and API routes differ between web and mobile. |
| **Data Models** | Single unified academic hierarchy: Program $\rightarrow$ Branch $\rightarrow$ Subject | In web: `courses` = Programs, `subjects` = Subjects.<br>In mobile: `programs` = Programs, `courses` = Subjects | **High**: Shared DB reads will fail or corrupt records without schema reconciliation. |
| **Payment Ledger** | Strict isolation between Vishva SaaS subscriptions and College student fees | Mobile has encrypted `payment_configs` and separate `PLATFORM_RAZORPAY_*`. Web uses single global credentials for both | **High**: Web platform mixes tuition money into the platform payment gateway account. |
| **Live Classes** | LiveKit WebRTC SFU with token authorization and lifecycle webhooks | No LiveKit is installed. Both web and mobile use Jitsi Meet (`meet.jit.si`) with Google Meet fallback | **Medium**: Jitsi works at zero recurring cost. LiveKit remains a potential future migration. |
| **Hostel Module** | Complete building/room/bed inventory, student applications, outpass, checkout, fee dues | Web: Basic rooms and occupants (concurrency race on allocation). Mobile: Allocation route assigns admin ID | **High**: Core operational and financial hostel requirements are incomplete. |
| **AI Ingestion (RAG)** | College-scoped vector embeddings and retrieval for PDFs and notes | Direct LLM prompting (Gemini/OpenAI) without vector databases or chunked document search | **Low**: Functional for current chat/tutoring; vector RAG can be planned as a future upgrade. |
