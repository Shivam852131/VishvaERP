# Vishva ERP — Role & Permission Matrix

| Module / Operation | Super Admin | College Admin | Faculty | Student | Parent |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Colleges (Create / Edit / Deactivate)** | Yes | No | No | No | No |
| **Platform Subscriptions** | Yes | View / Pay Own | No | No | No |
| **College Gateway Config (Razorpay)** | Read All | Create / Update Own | No | No | No |
| **User Administration (Invite / Toggle)** | All | College Scope | No | No | No |
| **Academic Hierarchy (Programs / Branches)**| View / Manage | Manage College | View | View | No |
| **Course & Subject Setup** | View | Create / Edit | View Assigned | View Enrolled | No |
| **Faculty Assignment** | View | Assign / Update | View Assigned | View Assigned | No |
| **Timetable Management** | View | Full Access | View Assigned | View Own | View Ward |
| **Attendance Session Creation** | View | Override / View | Create Assigned | No | No |
| **Attendance Marking** | View | Override | Mark Roster | Self (GPS/QR) | No |
| **Attendance Correction** | Audit View | College Audit | Assigned + Reason | No | No |
| **Exams & Question Banks** | Manage Global | Manage College | Create / Grade | Take / View | View Ward |
| **Live Classes (Jitsi / Meet)** | Audit View | Schedule / View | Host / Moderate | Join Enrolled | View |
| **Student Fee Billing & Plans** | No | Create / Manage | No | View / Pay | View / Pay |
| **Hostel Blocks & Rooms** | Audit View | Create / Edit / Delete| Warden Scope | View Available| View |
| **Hostel Bed Allocation** | Audit View | Allocate / Checkout | No | View Own Bed | View Ward Bed |
| **Hostel Outpass & Gatepass** | Audit View | Approve / Reject | No | Request Own | View Ward |
| **Campus Facilities (Library, Transport)** | Audit View | Full Management | Borrow / View | Borrow / View | View Routes |
| **AI Mentor / Tutor** | View Metrics | View Quota | Teaching Prompts | Study Prompts | Parent Prompts|
| **Security Audit Logs** | View All | View College | No | No | No |
