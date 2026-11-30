# Vishva ERP — Multi-Tenant Security Specification

## Security Perimeter & Tenant Boundary
Each educational institution onboarded to Vishva ERP represents an isolated tenant boundary keyed by `collegeId`.

### Rules of Tenant Isolation
1. **Server-Side Identity Scope**: The college identifier MUST ALWAYS be resolved server-side from the authenticated JWT session (`req.user.collegeId` or `req.userCollegeId`). Never trust a client-supplied `collegeId` parameter.
2. **Fail-Closed Filtering**: In query resolvers, an absent or invalid `collegeId` must fail closed (matching `_id: null`), preventing global collection scans across other institutions.
3. **Cross-Tenant IDOR Protection**: Object lookup paths (`/hostels/:id`, `/exams/:id`, `/fees/:id`, `/attendance/:id`) must verify `collegeId` in the query predicate (`findOne({ _id, collegeId })`).
4. **Super Admin Access Guard**: Super Admin operations are platform-scoped and explicitly authenticated via `isSuperAdmin` or `role === 'super_admin'`, with audit records logged in `security_audit_log`.

### Finding SEC-WEB-001 Remediation
In `vishva erp/backend/middleware/rbac.js`, `sameCollege` currently allows requests through if `collegeIdParam` is empty. 
Fix: Mandate that `req.collegeId = req.user.collegeId` is stamped onto all authenticated requests and rejected if empty for non-superadmin users.
