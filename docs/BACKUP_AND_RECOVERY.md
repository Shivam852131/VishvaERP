# Vishva ERP — Backup, Disaster Recovery & High Availability

## 1. High Availability Strategy
Vishva ERP leverages MongoDB Atlas cloud database clusters operating across 3-node replica sets (Primary-Secondary-Secondary) with automated failover and 99.995% SLA.

```mermaid
flowchart TD
    subgraph Atlas_Replica_Set["MongoDB Atlas M10+ Cluster"]
        P[(Primary Node\nWrites & Reads)]
        S1[(Secondary Node 1\nReplication)]
        S2[(Secondary Node 2\nReplication & Failover)]
    end

    subgraph Backup_Engine["Atlas Backup & Recovery"]
        Continuous[Continuous Cloud Backups]
        Snapshots[Daily Automated Snapshots\nRetained 30 Days]
        PITR[Point-in-Time Recovery\nGranular to 1 Minute]
    end

    P --> S1
    P --> S2
    P -.-> Continuous
    Continuous --> Snapshots
    Continuous --> PITR
```

---

## 2. Backup Schedules & Retention Policies
1. **Continuous Cloud Backups (Oplog)**: Tracks real-time cluster mutations to enable point-in-time recovery up to the preceding minute.
2. **Daily Snapshots**: Automated daily snapshots taken at 02:00 UTC and retained for 30 days.
3. **Weekly Snapshots**: Retained for 90 days.
4. **Monthly Archival**: Retained for 12 months for compliance and institution records.

---

## 3. Disaster Recovery (DR) Runbook

### 3.1 Scenario: Accidental Data Deletion or Corruption
1. **Identify Timestamp**: Identify the exact timestamp ($T_{error}$) immediately preceding the corruptive event.
2. **Initiate Point-in-Time Recovery (PITR)**:
   - In MongoDB Atlas Dashboard, select **Clusters** $\rightarrow$ **Backup** $\rightarrow$ **Restore**.
   - Select **Point-in-Time Restore** and specify $T_{error} - 1\text{ min}$.
   - Restore to a temporary staging cluster (`vishva-staging-restore`).
3. **Verify Integrity**: Run validation queries against tenant documents to confirm data restoration.
4. **Resync & Point Applications**: Point Render backend connection strings (`MONGO_URI` / `DATABASE_URL`) to the restored instance.

### 3.2 Scenario: Backend Cloud Service Outage (Render / Vercel)
- **Vercel Outage**: Web static PWA can be immediately served via fallback storage (AWS S3 / Cloudflare Pages) using identical build output.
- **Render Outage**: Docker containers can be deployed immediately on AWS ECS, DigitalOcean App Platform, or GCP Cloud Run using existing root `Dockerfile` and `render.yaml`.
