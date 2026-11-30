# Vishva ERP — GPS & Classroom Attendance Design

```mermaid
sequenceDiagram
    participant F as Faculty
    participant S as Student
    participant API as Backend API
    participant DB as MongoDB Atlas

    F->>API: POST /api/attendance/sessions (course, slot, location, radius)
    API->>DB: Insert attendance_session & emit realtime event
    S->>API: POST /api/attendance/mark (sessionId, lat, lng, accuracy)
    API->>API: Validate geofence distance (Haversine formula <= radius)
    API->>API: Validate enrollment, window, and mock location signals
    API->>DB: Upsert attendance_record (studentId, status: present)
    API-->>S: 200 OK (Marked present)
    opt Faculty Correction
        F->>API: PATCH /api/attendance/:id/correct (newStatus, reason)
        API->>DB: Update record & append to attendance_audit_log
    end
```

## Threat Model & Risk Controls
- **GPS Coordinates Spoofing**: GPS coordinates alone do not prove physical presence. The app checks mock-provider flags and validates that reported accuracy is within acceptable thresholds (< 50m).
- **Time Window Enclosure**: Attendance sessions expire automatically after the lecture duration (e.g., 45-60 minutes).
- **Immutable Audit Trail**: Corrections require an explicit reason string and record the `correctedBy` faculty ID, timestamp, and original status.
