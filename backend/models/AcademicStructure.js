const mongoose = require('mongoose');

const academicSessionSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  name: { type: String, required: true, trim: true },
  startDate: { type: String, default: null },
  endDate: { type: String, default: null },
  isCurrent: { type: Boolean, default: false },
  active: { type: Boolean, default: true },
}, { timestamps: true, collection: 'academic_sessions' });

academicSessionSchema.index({ collegeId: 1, name: 1 });

const programSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  name: { type: String, required: true, trim: true },
  code: { type: String, required: true, trim: true, uppercase: true },
  level: { type: String, default: 'undergraduate' },
  durationYears: { type: Number, default: 3, min: 1, max: 10 },
  semestersPerYear: { type: Number, default: 2, min: 1, max: 4 },
  totalSemesters: { type: Number, default: 6 },
  active: { type: Boolean, default: true },
}, { timestamps: true, collection: 'programs' });

programSchema.index({ collegeId: 1, name: 1 });

const branchSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  programId: { type: mongoose.Schema.Types.ObjectId, ref: 'Program', required: true, index: true },
  name: { type: String, required: true, trim: true },
  code: { type: String, required: true, trim: true, uppercase: true },
  active: { type: Boolean, default: true },
}, { timestamps: true, collection: 'branches' });

branchSchema.index({ programId: 1, code: 1 });

const sectionSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  programId: { type: mongoose.Schema.Types.ObjectId, ref: 'Program', required: true, index: true },
  branchId: { type: mongoose.Schema.Types.ObjectId, ref: 'Branch', default: null },
  name: { type: String, required: true, trim: true, uppercase: true },
  year: { type: Number, required: true, min: 1, max: 10 },
  capacity: { type: Number, default: 60 },
  active: { type: Boolean, default: true },
}, { timestamps: true, collection: 'sections' });

sectionSchema.index({ collegeId: 1, programId: 1, year: 1 });

const facultyAssignmentSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  sessionId: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicSession', required: true },
  courseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
  sectionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Section', required: true },
  facultyId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  programId: { type: mongoose.Schema.Types.ObjectId, ref: 'Program', default: null },
  branchId: { type: mongoose.Schema.Types.ObjectId, ref: 'Branch', default: null },
  year: { type: Number, default: null },
  semester: { type: Number, default: null },
  active: { type: Boolean, default: true },
}, { timestamps: true, collection: 'faculty_assignments' });

facultyAssignmentSchema.index({ collegeId: 1, facultyId: 1, active: 1 });
facultyAssignmentSchema.index({ sessionId: 1, courseId: 1, sectionId: 1 });

const studentEnrollmentSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  sessionId: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicSession', required: true },
  programId: { type: mongoose.Schema.Types.ObjectId, ref: 'Program', required: true },
  branchId: { type: mongoose.Schema.Types.ObjectId, ref: 'Branch', default: null },
  year: { type: Number, required: true, min: 1, max: 10 },
  semester: { type: Number, required: true, min: 1, max: 12 },
  sectionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Section', default: null },
  status: { type: String, enum: ['active', 'promoted', 'inactive'], default: 'active' },
  promotedAt: { type: String, default: null },
  promotedTo: { type: mongoose.Schema.Types.Mixed, default: null },
  promotedFrom: { type: mongoose.Schema.Types.Mixed, default: null },
}, { timestamps: true, collection: 'student_enrollments' });

studentEnrollmentSchema.index({ collegeId: 1, studentId: 1, sessionId: 1, status: 1 });

const courseEnrollmentSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', index: true },
  studentId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  courseId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  sessionId: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicSession', default: null },
  enrolledAt: { type: Date, default: Date.now },
}, { timestamps: true, collection: 'course_enrollments' });

courseEnrollmentSchema.index({ collegeId: 1, courseId: 1, studentId: 1 });

module.exports = {
  AcademicSession: mongoose.models.AcademicSession || mongoose.model('AcademicSession', academicSessionSchema),
  Program: mongoose.models.Program || mongoose.model('Program', programSchema),
  Branch: mongoose.models.Branch || mongoose.model('Branch', branchSchema),
  Section: mongoose.models.Section || mongoose.model('Section', sectionSchema),
  FacultyAssignment: mongoose.models.FacultyAssignment || mongoose.model('FacultyAssignment', facultyAssignmentSchema),
  StudentEnrollment: mongoose.models.StudentEnrollment || mongoose.model('StudentEnrollment', studentEnrollmentSchema),
  CourseEnrollment: mongoose.models.CourseEnrollment || mongoose.model('CourseEnrollment', courseEnrollmentSchema),
};
