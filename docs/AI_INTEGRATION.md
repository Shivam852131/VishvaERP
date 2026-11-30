# Vishva ERP — AI Integration & Architecture

## 1. Overview & Current Reality
The Vishva ERP ecosystem integrates AI capabilities across student tutoring, exam question generation, and study plan scheduling:
- **Primary Model**: Google Gemini (`gemini-2.5-flash` / `gemini-1.5-flash`).
- **Secondary / Fallback Providers**: OpenAI (`gpt-4o-mini`), Groq (`llama-3.3-70b-versatile`), and deterministic local template fallbacks.
- **RAG Reality**: Currently, AI interactions perform direct prompt pass-through with context assembly. No vector databases (Chroma/Pinecone) are currently deployed in production, maintaining zero infrastructure overhead.

```mermaid
flowchart TD
    User([Student / Faculty]) --> API[API Gateway /api/ai]
    API --> Guard[Tenant & Rate Limit Guard]
    Guard --> Assemble[Prompt & Subject Context Assembly]
    Assemble --> Engine{AI Provider Service}
    Engine -->|Primary| Gemini[Google Gemini 2.5/1.5 Flash]
    Engine -->|Failover 1| OpenAI[OpenAI GPT-4o-mini]
    Engine -->|Failover 2| LocalMock[Offline Heuristic Generator]
    Gemini --> OutCheck[Output Sanitization & Anti-Leak Check]
    OpenAI --> OutCheck
    LocalMock --> OutCheck
    OutCheck --> User
```

---

## 2. Implemented AI Features

### 2.1 AI Mentor & Tutor (`POST /api/ai/chat`)
- Contextual academic tutoring bound to student's enrolled subjects and syllabus topics.
- System prompt instructs strict educational tone, preventing out-of-scope non-academic responses.
- Injects college identity and department context while strictly isolating student questions within tenant boundaries.

### 2.2 Question Bank Generator (`POST /api/ai/generate-questions`)
- Generates categorized MCQs, short answers, and long answers with answer keys and Bloom's taxonomy difficulty ratings.
- Allows faculty to export generated questions directly into exams or question banks.

### 2.3 Automated Study Planner
- Analyzes low attendance and pending assignment deadlines to synthesize an adaptive 7-day study revision timetable.

---

## 3. Privacy, Security & Cost Controls
1. **PII Redaction**: Student names, phone numbers, and financial details are stripped from prompts prior to dispatching requests to external LLM APIs.
2. **Rate Limiting**: AI endpoints are throttled using `express-rate-limit` (20 requests/minute per IP/user) to prevent cost surges.
3. **Graceful Degradation**: If third-party LLM APIs experience outages or rate limits, the system seamlessly falls back to pre-compiled curriculum templates without crashing user interfaces.
