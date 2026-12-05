const mongoose = require('mongoose');

const assetSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  name: { type: String, required: true, trim: true },
  category: { type: String, default: 'equipment' },
  serialNumber: { type: String, default: '' },
  location: { type: String, default: '' },
  status: { type: String, default: 'available' },
  condition: { type: String, default: 'good' },
  purchaseDate: { type: String, default: '' },
  value: { type: Number, default: 0 },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'assets', timestamps: true });

const assetMaintenanceSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  assetId: { type: mongoose.Schema.Types.Mixed, required: true },
  title: { type: String, default: 'Maintenance' },
  description: { type: String, default: '' },
  status: { type: String, default: 'scheduled' },
  priority: { type: String, default: 'medium' },
  reportedBy: { type: mongoose.Schema.Types.Mixed, default: null },
  scheduledDate: { type: String, default: '' },
  cost: { type: Number, default: 0 },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'asset_maintenance', timestamps: true });

// Unified gate_passes collection (supports both Student GatePass AND Visitor GatePass)
const gatePassSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  studentId: { type: mongoose.Schema.Types.Mixed, default: null, index: true },
  studentName: { type: String, default: 'Student' },
  reason: { type: String, default: '' },
  outTime: { type: String, default: '' },
  inTime: { type: String, default: '' },
  status: { type: String, enum: ['pending', 'approved', 'rejected', 'checked_out', 'returned', 'expired'], default: 'pending' },
  approvedBy: { type: String, default: null },
  qrCode: { type: String, index: true },
  verifiedAt: { type: String, default: null },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'gate_passes', timestamps: true });

const canteenItemSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, default: null, index: true },
  name: { type: String, required: true },
  category: { type: String, default: 'Snacks' },
  price: { type: Number, required: true, min: 0 },
  available: { type: Boolean, default: true },
  imageUrl: { type: String, default: '' },
}, { collection: 'canteen_items', timestamps: true });

const canteenOrderSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  userId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  userName: { type: String, default: '' },
  items: [{ id: String, name: String, price: Number, quantity: Number }],
  totalAmount: { type: Number, required: true, min: 0 },
  status: { type: String, enum: ['preparing', 'ready', 'completed', 'cancelled'], default: 'preparing' },
  tokenNumber: { type: String, default: '' },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'canteen_orders', timestamps: true });

const admissionApplicationSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  applicationNo: { type: String, required: true, unique: true },
  applicantUserId: { type: mongoose.Schema.Types.Mixed, default: null, index: true },
  applicantName: { type: String, required: true },
  email: { type: String, required: true, lowercase: true },
  phone: { type: String, required: true },
  course: { type: String, required: true },
  previousMarks: { type: String, default: '85%' },
  address: { type: String, default: '' },
  status: { type: String, enum: ['submitted', 'under_review', 'approved', 'rejected', 'waitlisted'], default: 'submitted' },
  remarks: { type: String, default: '' },
  updatedBy: { type: String, default: null },
  createdAt: { type: String, default: () => new Date().toISOString() },
  updatedAt: { type: String, default: null },
}, { collection: 'admission_applications', timestamps: true });

const localShareSessionSchema = new mongoose.Schema({
  sessionId: { type: String, required: true, unique: true },
  shareCode: { type: String, required: true, unique: true },
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  teacherId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  teacherName: { type: String, default: '' },
  title: { type: String, required: true },
  description: { type: String, default: '' },
  files: [new mongoose.Schema({ fileId: String, name: String, size: Number, type: { type: String }, checksum: String, chunkCount: Number }, { _id: false })],
  status: { type: String, enum: ['active', 'ended', 'expired'], default: 'active', index: true },
  maxParticipants: { type: Number, default: 200 },
  participantCount: { type: Number, default: 0 },
  expiresAt: { type: String, required: true },
  endedAt: { type: String, default: null },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'localshare_sessions', timestamps: true });

const googleWorkspaceConfigSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, unique: true },
  spreadsheetId: { type: String, default: null },
  spreadsheetUrl: { type: String, default: null },
  enabled: { type: Boolean, default: true },
  types: { type: mongoose.Schema.Types.Mixed, default: null },
  ownedBy: { type: String, default: 'college' },
}, { collection: 'google_workspace_configs', timestamps: true });

const googleSheetSyncQueueSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  type: { type: String, required: true },
  row: { type: mongoose.Schema.Types.Mixed, required: true },
  status: { type: String, enum: ['pending', 'synced', 'failed'], default: 'pending', index: true },
  attempts: { type: Number, default: 0 },
  error: { type: String, default: null },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'google_sheet_sync_queue', timestamps: true });

const liveSessionAndroidSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  courseId: { type: mongoose.Schema.Types.Mixed, default: null },
  courseName: { type: String, default: null },
  hostId: { type: mongoose.Schema.Types.Mixed, required: true },
  hostName: { type: String, default: '' },
  title: { type: String, required: true },
  description: { type: String, default: '' },
  scheduledAt: { type: String, default: () => new Date().toISOString() },
  startedAt: { type: String, default: null },
  endedAt: { type: String, default: null },
  durationMinutes: { type: Number, default: 60 },
  status: { type: String, enum: ['scheduled', 'live', 'active', 'ended'], default: 'scheduled' },
  meetingUrl: { type: String, default: null },
  roomName: { type: String, default: null },
  recordingUrl: { type: String, default: null },
  allowChat: { type: Boolean, default: true },
  allowQuestions: { type: Boolean, default: true },
  department: { type: String, default: null },
  year: { type: Number, default: null },
  tags: [String],
  materials: [mongoose.Schema.Types.Mixed],
  participants: [mongoose.Schema.Types.Mixed],
  messages: [mongoose.Schema.Types.Mixed],
  questions: [mongoose.Schema.Types.Mixed],
  polls: [mongoose.Schema.Types.Mixed],
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'live_sessions', timestamps: true });

const placementDriveAndroidSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  company: { type: String, required: true },
  role: { type: String, required: true },
  ctc: { type: String, default: '' },
  location: { type: String, default: '' },
  description: { type: String, default: '' },
  eligibility: { type: mongoose.Schema.Types.Mixed, default: {} },
  deadline: { type: String, default: '' },
  status: { type: String, enum: ['open', 'closed', 'completed'], default: 'open' },
  applicants: [{ studentId: mongoose.Schema.Types.Mixed, status: String, appliedAt: String, resumeUrl: String }],
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'placement_drives_mobile', timestamps: true });

const placementAppAndroidSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  driveId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  studentId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  studentName: { type: String, default: '' },
  studentEmail: { type: String, default: '' },
  resumeUrl: { type: String, default: '' },
  coverNote: { type: String, default: '' },
  status: { type: String, enum: ['applied', 'shortlisted', 'interviewing', 'offered', 'rejected', 'withdrawn'], default: 'applied' },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'placement_applications_mobile', timestamps: true });

const transportRouteAndroidSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  name: { type: String, required: true },
  routeNumber: { type: String, default: '' },
  driverName: { type: String, default: '' },
  driverPhone: { type: String, default: '' },
  vehicleNumber: { type: String, default: '' },
  capacity: { type: Number, default: 40 },
  stops: [mongoose.Schema.Types.Mixed],
  fee: { type: Number, default: 0 },
  active: { type: Boolean, default: true },
}, { collection: 'transport_routes', timestamps: true });

const transportEnrollmentSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  routeId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  studentId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  stopName: { type: String, default: '' },
  startDate: { type: String, default: () => new Date().toISOString() },
  status: { type: String, enum: ['active', 'cancelled'], default: 'active' },
}, { collection: 'transport_enrollments', timestamps: true });

const hostelAllocationAndroidSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  hostelId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  studentId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  studentName: { type: String, default: '' },
  roomNumber: { type: String, default: '' },
  bedNumber: { type: String, default: '' },
  status: { type: String, enum: ['allocated', 'active', 'vacated'], default: 'allocated' },
  allocatedBy: { type: mongoose.Schema.Types.Mixed, default: null },
  allocatedAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'hostel_allocations', timestamps: true });

const liveMessageAndroidSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  sessionId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  text: { type: String, required: true },
  authorId: { type: mongoose.Schema.Types.Mixed, required: true },
  authorName: { type: String, default: '' },
  authorRole: { type: String, default: '' },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'live_messages', timestamps: true });

const liveQuestionAndroidSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  sessionId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  text: { type: String, required: true },
  authorId: { type: mongoose.Schema.Types.Mixed, required: true },
  authorName: { type: String, default: '' },
  anonymous: { type: Boolean, default: false },
  upvoters: { type: [mongoose.Schema.Types.Mixed], default: [] },
  answer: { type: String, default: null },
  answeredAt: { type: String, default: null },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'live_questions', timestamps: true });

const livePollAndroidSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  sessionId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  question: { type: String, required: true },
  options: { type: [String], default: [] },
  votes: { type: [new mongoose.Schema({ userId: mongoose.Schema.Types.Mixed, optionIndex: Number, at: String }, { _id: false })], default: [] },
  status: { type: String, enum: ['open', 'closed'], default: 'open' },
  createdBy: { type: mongoose.Schema.Types.Mixed },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'live_polls', timestamps: true });

const liveParticipantAndroidSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  sessionId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  studentId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  studentName: { type: String, default: '' },
  role: { type: String, default: 'student' },
  handRaised: { type: Boolean, default: false },
  handRaisedAt: { type: String, default: null },
  joinedAt: { type: String, default: () => new Date().toISOString() },
  leftAt: { type: String, default: null },
}, { collection: 'live_participants', timestamps: true });

module.exports = {
  Asset: mongoose.models.Asset || mongoose.model('Asset', assetSchema),
  AssetMaintenance: mongoose.models.AssetMaintenance || mongoose.model('AssetMaintenance', assetMaintenanceSchema),
  GatePass: mongoose.models.GatePass || mongoose.model('GatePass', gatePassSchema),
  CanteenItem: mongoose.models.CanteenItem || mongoose.model('CanteenItem', canteenItemSchema),
  CanteenOrder: mongoose.models.CanteenOrder || mongoose.model('CanteenOrder', canteenOrderSchema),
  AdmissionApplication: mongoose.models.AdmissionApplication || mongoose.model('AdmissionApplication', admissionApplicationSchema),
  LocalShareSession: mongoose.models.LocalShareSession || mongoose.model('LocalShareSession', localShareSessionSchema),
  GoogleWorkspaceConfig: mongoose.models.GoogleWorkspaceConfig || mongoose.model('GoogleWorkspaceConfig', googleWorkspaceConfigSchema),
  GoogleSheetSyncQueue: mongoose.models.GoogleSheetSyncQueue || mongoose.model('GoogleSheetSyncQueue', googleSheetSyncQueueSchema),
  LiveSessionAndroid: mongoose.models.LiveSessionAndroid || mongoose.model('LiveSessionAndroid', liveSessionAndroidSchema),
  LiveMessageAndroid: mongoose.models.LiveMessageAndroid || mongoose.model('LiveMessageAndroid', liveMessageAndroidSchema),
  LiveQuestionAndroid: mongoose.models.LiveQuestionAndroid || mongoose.model('LiveQuestionAndroid', liveQuestionAndroidSchema),
  LivePollAndroid: mongoose.models.LivePollAndroid || mongoose.model('LivePollAndroid', livePollAndroidSchema),
  LiveParticipantAndroid: mongoose.models.LiveParticipantAndroid || mongoose.model('LiveParticipantAndroid', liveParticipantAndroidSchema),
  PlacementDriveAndroid: mongoose.models.PlacementDriveAndroid || mongoose.model('PlacementDriveAndroid', placementDriveAndroidSchema),
  PlacementAppAndroid: mongoose.models.PlacementAppAndroid || mongoose.model('PlacementAppAndroid', placementAppAndroidSchema),
  TransportRouteAndroid: mongoose.models.TransportRouteAndroid || mongoose.model('TransportRouteAndroid', transportRouteAndroidSchema),
  TransportEnrollment: mongoose.models.TransportEnrollment || mongoose.model('TransportEnrollment', transportEnrollmentSchema),
  HostelAllocationAndroid: mongoose.models.HostelAllocationAndroid || mongoose.model('HostelAllocationAndroid', hostelAllocationAndroidSchema),
};
