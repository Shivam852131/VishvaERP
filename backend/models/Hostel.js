const mongoose = require('mongoose');

const hostelSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true },
  name: { type: String, required: true },
  type: { type: String, enum: ['boys', 'girls', 'coed'], required: true },
  blockCode: { type: String },
  totalRooms: { type: Number, required: true },
  warden: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  wardenContact: {
    name: String,
    phone: String,
    email: String,
    office: String,
  },
  facilities: [{ type: String }],
  messType: { type: String, enum: ['veg', 'non-veg', 'both'], default: 'both' },
  rules: [{ type: String }],
  curfewTime: { type: String, default: '09:30 PM' },
  address: { type: String },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

const roomSchema = new mongoose.Schema({
  hostelId: { type: mongoose.Schema.Types.ObjectId, ref: 'Hostel', required: true },
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true },
  roomNumber: { type: String, required: true },
  floor: { type: Number, default: 1 },
  roomType: {
    type: String,
    enum: ['single', 'double', 'triple', 'four-bed', 'dormitory', 'deluxe'],
    default: 'double',
  },
  capacity: { type: Number, required: true },
  occupants: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  feePerTerm: { type: Number, default: 0 },
  amenities: [{ type: String }],
  status: {
    type: String,
    enum: ['available', 'occupied', 'maintenance', 'reserved'],
    default: 'available',
  },
  maintenanceLogs: [{
    date: { type: Date, default: Date.now },
    issue: { type: String, required: true },
    status: { type: String, enum: ['reported', 'in-progress', 'resolved'], default: 'reported' },
    notes: String,
    inspectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  }],
}, { timestamps: true });

roomSchema.index({ hostelId: 1, roomNumber: 1 }, { unique: true });
roomSchema.index({ collegeId: 1 });
roomSchema.index({ collegeId: 1, status: 1 });

const bedSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true },
  hostelId: { type: mongoose.Schema.Types.ObjectId, ref: 'Hostel', required: true },
  roomId: { type: mongoose.Schema.Types.ObjectId, ref: 'Room', required: true },
  bedNumber: { type: String, required: true },
  status: {
    type: String,
    enum: ['available', 'occupied', 'maintenance', 'blocked'],
    default: 'available',
  },
  currentStudentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  allocatedAt: { type: Date, default: null },
}, { timestamps: true });

bedSchema.index({ roomId: 1, bedNumber: 1 }, { unique: true });
bedSchema.index({ collegeId: 1, status: 1 });
bedSchema.index({ currentStudentId: 1 });

const hostelApplicationSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true },
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  hostelId: { type: mongoose.Schema.Types.ObjectId, ref: 'Hostel', required: true },
  requestedRoomType: { type: String, default: 'double' },
  emergencyContact: {
    name: String,
    relation: String,
    phone: String,
  },
  status: {
    type: String,
    enum: ['pending', 'approved', 'waitlisted', 'rejected', 'cancelled'],
    default: 'pending',
  },
  reviewReason: { type: String, default: '' },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  decisionDate: { type: Date, default: null },
}, { timestamps: true });

hostelApplicationSchema.index({ collegeId: 1, studentId: 1, status: 1 });
hostelApplicationSchema.index({ hostelId: 1, status: 1 });

const hostelOutpassSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true },
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  hostelId: { type: mongoose.Schema.Types.ObjectId, ref: 'Hostel', required: true },
  roomId: { type: mongoose.Schema.Types.ObjectId, ref: 'Room' },
  reason: { type: String, required: true },
  outTime: { type: Date, required: true },
  expectedReturnTime: { type: Date, required: true },
  actualReturnTime: { type: Date, default: null },
  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected', 'completed', 'overdue'],
    default: 'pending',
  },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  remarks: { type: String, default: '' },
}, { timestamps: true });

hostelOutpassSchema.index({ collegeId: 1, studentId: 1, status: 1 });
hostelOutpassSchema.index({ hostelId: 1, status: 1 });

const hostelVisitorSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true },
  hostelId: { type: mongoose.Schema.Types.ObjectId, ref: 'Hostel', required: true },
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  visitorName: { type: String, required: true },
  visitorPhone: { type: String, required: true },
  relationship: { type: String, required: true },
  entryTime: { type: Date, default: Date.now },
  exitTime: { type: Date, default: null },
  purpose: { type: String, default: 'General visit' },
}, { timestamps: true });

hostelVisitorSchema.index({ collegeId: 1, hostelId: 1, entryTime: -1 });

// Dynamic Mess Menu Schema
const messMenuSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  hostelId: { type: mongoose.Schema.Types.ObjectId, ref: 'Hostel' },
  schedule: { type: Object, required: true },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

messMenuSchema.index({ collegeId: 1, hostelId: 1 });

// Daily Hostel Roll Call / Night Attendance Schema
const hostelRollCallSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  hostelId: { type: mongoose.Schema.Types.ObjectId, ref: 'Hostel', required: true },
  date: { type: String, required: true }, // YYYY-MM-DD
  markedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  records: [{
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    roomNumber: { type: String, default: '' },
    status: { type: String, enum: ['present', 'absent', 'outpass', 'leave'], default: 'present' },
    remarks: { type: String, default: '' },
  }],
}, { timestamps: true });

hostelRollCallSchema.index({ collegeId: 1, hostelId: 1, date: 1 }, { unique: true });

const Hostel = mongoose.model('Hostel', hostelSchema);
const Room = mongoose.model('Room', roomSchema);
const Bed = mongoose.model('Bed', bedSchema);
const HostelApplication = mongoose.model('HostelApplication', hostelApplicationSchema);
const HostelOutpass = mongoose.model('HostelOutpass', hostelOutpassSchema);
const HostelVisitor = mongoose.model('HostelVisitor', hostelVisitorSchema);
const MessMenu = mongoose.model('MessMenu', messMenuSchema);
const HostelRollCall = mongoose.model('HostelRollCall', hostelRollCallSchema);

module.exports = {
  Hostel,
  Room,
  Bed,
  HostelApplication,
  HostelOutpass,
  HostelVisitor,
  MessMenu,
  HostelRollCall,
};
