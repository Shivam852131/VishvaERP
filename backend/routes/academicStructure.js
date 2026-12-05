const express = require('express');
const asyncHandler = require('../middleware/asyncHandler');
const { protect } = require('../middleware/auth');
const { authorize, requireCollegeAccess, collegeFilter, canonicalRole, isSuperAdmin } = require('../middleware/rbac');
const College = require('../models/College');
const Course = require('../models/Course');
const User = require('../models/User');
const {
  AcademicSession,
  Program,
  Branch,
  Section,
  FacultyAssignment,
  StudentEnrollment,
  CourseEnrollment,
} = require('../models/AcademicStructure');
const { oid, bothForms, nowIso, escapeRegex, paginationParams, sendErr, sendList } = require('../utils/androidHelpers');

const router = express.Router();

const SUBJECT_TYPES = ['theory', 'practical', 'lab', 'elective'];
const DEFAULT_SETTINGS = { allowCoTeaching: true, attendanceCorrectionWindowDays: 0 };

const normalizeName = (v) => String(v == null ? '' : v).trim().replace(/\s+/g, ' ');
const toPositiveInt = (v, fallback) => {
  const n = parseInt(v, 10);
  return Number.isNaN(n) ? fallback : n;
};
const isValidDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime());
const initialsOf = (name) => {
  const words = normalizeName(name).split(' ').filter(Boolean);
  if (!words.length) return 'NA';
  return words.length === 1 ? words[0].slice(0, 4).toUpperCase() : words.map((w) => w[0]).join('').slice(0, 6).toUpperCase();
};

const serializeSession = (s) => ({
  id: String(s._id),
  name: s.name,
  start_date: s.startDate || null,
  end_date: s.endDate || null,
  is_current: Boolean(s.isCurrent),
  active: s.active !== false,
  college_id: s.collegeId ? String(s.collegeId) : null,
  created_at: s.createdAt,
});

const serializeProgram = (p) => ({
  id: String(p._id),
  name: p.name,
  code: p.code,
  level: p.level || 'undergraduate',
  duration_years: p.durationYears || 3,
  semesters_per_year: p.semestersPerYear || 2,
  total_semesters: p.totalSemesters || 6,
  active: p.active !== false,
  college_id: p.collegeId ? String(p.collegeId) : null,
  created_at: p.createdAt,
});

const serializeBranch = (b) => ({
  id: String(b._id),
  program_id: b.programId ? String(b.programId) : null,
  name: b.name,
  code: b.code,
  active: b.active !== false,
  college_id: b.collegeId ? String(b.collegeId) : null,
  created_at: b.createdAt,
});

const serializeSection = (s) => ({
  id: String(s._id),
  program_id: s.programId ? String(s.programId) : null,
  branch_id: s.branchId ? String(s.branchId) : null,
  name: s.name,
  year: s.year,
  capacity: s.capacity || 60,
  active: s.active !== false,
  college_id: s.collegeId ? String(s.collegeId) : null,
  created_at: s.createdAt,
});

const serializeSubject = (c) => ({
  id: String(c._id),
  name: c.name,
  code: c.code,
  department: c.department || undefined,
  program_id: c.programId ? String(c.programId) : null,
  branch_id: c.branchId ? String(c.branchId) : null,
  year: c.year || null,
  semester: c.semester || null,
  subject_type: c.subjectType || 'theory',
  credits: c.credits ?? 3,
  faculty_id: c.facultyId ? String(c.facultyId) : null,
  session_ids: Array.isArray(c.sessionIds) ? c.sessionIds.map(String) : [],
  active: c.active !== false && c.isActive !== false,
  college_id: c.collegeId ? String(c.collegeId) : null,
});

const serializeAssignment = (a, courseMap, facultyMap, sectionMap) => {
  const course = courseMap.get(String(a.courseId));
  const faculty = facultyMap.get(String(a.facultyId));
  const section = sectionMap.get(String(a.sectionId));
  return {
    id: String(a._id),
    session_id: String(a.sessionId),
    course_id: String(a.courseId),
    course_name: course?.name || '',
    course_code: course?.code || '',
    section_id: String(a.sectionId),
    section_name: section?.name || '',
    faculty_id: String(a.facultyId),
    faculty_name: faculty?.name || '',
    program_id: a.programId ? String(a.programId) : null,
    branch_id: a.branchId ? String(a.branchId) : null,
    year: a.year || null,
    semester: a.semester || null,
    active: a.active !== false,
  };
};

async function loadScoped(Model, req, rawId, label) {
  const id = oid(rawId);
  if (!id) return { status: 400, message: `Invalid ${label} id.` };
  const doc = await Model.findOne({ _id: id, ...collegeFilter(req) }).lean();
  if (!doc) return { status: 404, message: `${label} not found.` };
  return { doc };
}

function resolveCollegeForMutation(req) {
  if (isSuperAdmin(req.user)) {
    const reqCid = oid(req.body?.college_id ?? req.body?.collegeId ?? req.query?.collegeId);
    if (reqCid) return reqCid;
  }
  return oid(req.collegeId || req.user.collegeId);
}

async function getAcademicSettings(req) {
  const collegeId = oid(req.collegeId || req.user.collegeId);
  if (!collegeId) return { ...DEFAULT_SETTINGS };
  const col = await College.findById(collegeId).select('settings').lean();
  return { ...DEFAULT_SETTINGS, ...(col?.settings || {}) };
}

router.use(protect, requireCollegeAccess);
const MANAGE = authorize('college_admin', 'super_admin');
const READ = authorize('college_admin', 'super_admin', 'faculty', 'student');

// ── Sessions ─────────────────────────────────────────────────────────────────
router.get('/sessions', READ, asyncHandler(async (req, res) => {
  const filter = { ...collegeFilter(req) };
  if (req.query.active === '1') filter.active = { $ne: false };
  const { skip, limit } = paginationParams(req.query, { defaultSize: 500, maxSize: 500 });
  const [sessions, total] = await Promise.all([
    AcademicSession.find(filter).sort({ startDate: -1, createdAt: -1 }).skip(skip).limit(limit).lean(),
    AcademicSession.countDocuments(filter),
  ]);
  return sendList(res, req, sessions.map(serializeSession), total, 'sessions');
}));

router.post('/sessions', MANAGE, asyncHandler(async (req, res) => {
  const name = normalizeName(req.body.name);
  if (!name) return sendErr(res, req, 'Academic session name is required.', 400);
  const startDate = req.body.start_date || req.body.startDate || null;
  const endDate = req.body.end_date || req.body.endDate || null;
  if (startDate && !isValidDate(startDate)) return sendErr(res, req, 'Start date must be YYYY-MM-DD.', 400);
  if (endDate && !isValidDate(endDate)) return sendErr(res, req, 'End date must be YYYY-MM-DD.', 400);
  if (startDate && endDate && startDate > endDate) return sendErr(res, req, 'End date must be on or after the start date.', 400);

  const collegeId = resolveCollegeForMutation(req);
  if (!collegeId) return sendErr(res, req, 'Select a college first.', 400);

  const dupe = await AcademicSession.findOne({ collegeId, name: { $regex: `^${escapeRegex(name)}$`, $options: 'i' } }).lean();
  if (dupe) return sendErr(res, req, 'An academic session with this name already exists.', 409);

  const isCurrent = Boolean(req.body.is_current);
  if (isCurrent) await AcademicSession.updateMany({ collegeId }, { $set: { isCurrent: false } });

  const doc = await AcademicSession.create({
    collegeId,
    name,
    startDate,
    endDate,
    isCurrent,
    active: req.body.active === undefined ? true : Boolean(req.body.active),
  });
  return res.status(201).json(serializeSession(doc));
}));

router.put('/sessions/:id', MANAGE, asyncHandler(async (req, res) => {
  const { status, message, doc } = await loadScoped(AcademicSession, req, req.params.id, 'academic session');
  if (status) return sendErr(res, req, message, status);

  const $set = {};
  if (req.body.name !== undefined) {
    const name = normalizeName(req.body.name);
    if (!name) return sendErr(res, req, 'Academic session name cannot be empty.', 400);
    const dupe = await AcademicSession.findOne({
      collegeId: doc.collegeId,
      name: { $regex: `^${escapeRegex(name)}$`, $options: 'i' },
      _id: { $ne: doc._id },
    }).lean();
    if (dupe) return sendErr(res, req, 'An academic session with this name already exists.', 409);
    $set.name = name;
  }
  if (req.body.start_date !== undefined || req.body.startDate !== undefined) {
    const v = req.body.start_date || req.body.startDate;
    if (v && !isValidDate(v)) return sendErr(res, req, 'Start date must be YYYY-MM-DD.', 400);
    $set.startDate = v || null;
  }
  if (req.body.end_date !== undefined || req.body.endDate !== undefined) {
    const v = req.body.end_date || req.body.endDate;
    if (v && !isValidDate(v)) return sendErr(res, req, 'End date must be YYYY-MM-DD.', 400);
    $set.endDate = v || null;
  }
  if (req.body.active !== undefined) $set.active = Boolean(req.body.active);
  if (req.body.is_current === true) {
    await AcademicSession.updateMany({ collegeId: doc.collegeId, _id: { $ne: doc._id } }, { $set: { isCurrent: false } });
    $set.isCurrent = true;
  } else if (req.body.is_current === false) {
    $set.isCurrent = false;
  }

  const updated = await AcademicSession.findByIdAndUpdate(doc._id, { $set }, { new: true });
  return res.json(serializeSession(updated));
}));

// ── Programs ─────────────────────────────────────────────────────────────────
router.get('/programs', READ, asyncHandler(async (req, res) => {
  const filter = { ...collegeFilter(req) };
  if (req.query.active === '1') filter.active = { $ne: false };
  const { skip, limit } = paginationParams(req.query, { defaultSize: 500, maxSize: 500 });
  const [programs, total] = await Promise.all([
    Program.find(filter).sort({ name: 1 }).skip(skip).limit(limit).lean(),
    Program.countDocuments(filter),
  ]);
  return sendList(res, req, programs.map(serializeProgram), total, 'programs');
}));

router.post('/programs', MANAGE, asyncHandler(async (req, res) => {
  const name = normalizeName(req.body.name);
  if (!name) return sendErr(res, req, 'Programme name is required.', 400);
  const collegeId = resolveCollegeForMutation(req);
  if (!collegeId) return sendErr(res, req, 'Select a college first.', 400);

  const dupe = await Program.findOne({ collegeId, name: { $regex: `^${escapeRegex(name)}$`, $options: 'i' } }).lean();
  if (dupe) return sendErr(res, req, 'A programme with this name already exists.', 409);

  const durationYears = toPositiveInt(req.body.durationYears ?? req.body.duration_years, 3);
  const semestersPerYear = toPositiveInt(req.body.semestersPerYear ?? req.body.semesters_per_year, 2);
  if (durationYears < 1 || durationYears > 10) return sendErr(res, req, 'Duration must be between 1 and 10 years.', 400);
  if (semestersPerYear < 1 || semestersPerYear > 4) return sendErr(res, req, 'Semesters per year must be between 1 and 4.', 400);

  const code = (normalizeName(req.body.code) || initialsOf(name)).toUpperCase();
  const doc = await Program.create({
    collegeId,
    name,
    code,
    level: normalizeName(req.body.level) || 'undergraduate',
    durationYears,
    semestersPerYear,
    totalSemesters: toPositiveInt(req.body.totalSemesters ?? req.body.total_semesters, durationYears * semestersPerYear),
    active: req.body.active === undefined ? true : Boolean(req.body.active),
  });
  return res.status(201).json(serializeProgram(doc));
}));

router.put('/programs/:id', MANAGE, asyncHandler(async (req, res) => {
  const { status, message, doc } = await loadScoped(Program, req, req.params.id, 'programme');
  if (status) return sendErr(res, req, message, status);

  const $set = {};
  if (req.body.name !== undefined) {
    const name = normalizeName(req.body.name);
    if (!name) return sendErr(res, req, 'Programme name cannot be empty.', 400);
    $set.name = name;
  }
  if (req.body.code && normalizeName(req.body.code)) $set.code = normalizeName(req.body.code).toUpperCase();
  if (req.body.level !== undefined) $set.level = normalizeName(req.body.level) || 'undergraduate';
  if (req.body.duration_years !== undefined || req.body.durationYears !== undefined) {
    $set.durationYears = toPositiveInt(req.body.duration_years ?? req.body.durationYears, doc.durationYears || 3);
  }
  if (req.body.semesters_per_year !== undefined || req.body.semestersPerYear !== undefined) {
    $set.semestersPerYear = toPositiveInt(req.body.semesters_per_year ?? req.body.semestersPerYear, doc.semestersPerYear || 2);
  }
  if (req.body.active !== undefined) $set.active = Boolean(req.body.active);
  $set.totalSemesters = ($set.durationYears || doc.durationYears || 3) * ($set.semestersPerYear || doc.semestersPerYear || 2);

  const updated = await Program.findByIdAndUpdate(doc._id, { $set }, { new: true });
  return res.json(serializeProgram(updated));
}));

// ── Branches ─────────────────────────────────────────────────────────────────
router.get('/branches', READ, asyncHandler(async (req, res) => {
  const filter = { ...collegeFilter(req) };
  if (req.query.program_id || req.query.programId) {
    const pid = oid(req.query.program_id || req.query.programId);
    if (!pid) return sendErr(res, req, 'Invalid program id.', 400);
    filter.programId = pid;
  }
  if (req.query.active === '1') filter.active = { $ne: false };
  const { skip, limit } = paginationParams(req.query, { defaultSize: 500, maxSize: 500 });
  const [branches, total] = await Promise.all([
    Branch.find(filter).sort({ name: 1 }).skip(skip).limit(limit).lean(),
    Branch.countDocuments(filter),
  ]);
  return sendList(res, req, branches.map(serializeBranch), total, 'branches');
}));

router.post('/branches', MANAGE, asyncHandler(async (req, res) => {
  const name = normalizeName(req.body.name);
  if (!name) return sendErr(res, req, 'Branch name is required.', 400);
  const { status, message, doc: program } = await loadScoped(Program, req, req.body.program_id ?? req.body.programId, 'programme');
  if (status) return sendErr(res, req, message, status);

  const code = (normalizeName(req.body.code) || initialsOf(name)).toUpperCase();
  const dupe = await Branch.findOne({ programId: program._id, code }).lean();
  if (dupe) return sendErr(res, req, `Branch code ${code} already exists in ${program.name}.`, 409);

  const doc = await Branch.create({
    collegeId: program.collegeId,
    programId: program._id,
    name,
    code,
    active: req.body.active === undefined ? true : Boolean(req.body.active),
  });
  return res.status(201).json(serializeBranch(doc));
}));

router.put('/branches/:id', MANAGE, asyncHandler(async (req, res) => {
  const { status, message, doc } = await loadScoped(Branch, req, req.params.id, 'branch');
  if (status) return sendErr(res, req, message, status);

  const $set = {};
  if (req.body.name !== undefined) $set.name = normalizeName(req.body.name);
  if (req.body.code && normalizeName(req.body.code)) $set.code = normalizeName(req.body.code).toUpperCase();
  if (req.body.active !== undefined) $set.active = Boolean(req.body.active);
  const updated = await Branch.findByIdAndUpdate(doc._id, { $set }, { new: true });
  return res.json(serializeBranch(updated));
}));

// ── Sections ─────────────────────────────────────────────────────────────────
router.get('/sections', READ, asyncHandler(async (req, res) => {
  const filter = { ...collegeFilter(req) };
  if (req.query.program_id || req.query.programId) filter.programId = oid(req.query.program_id || req.query.programId);
  if (req.query.branch_id || req.query.branchId) filter.branchId = oid(req.query.branch_id || req.query.branchId);
  if (req.query.year) filter.year = toPositiveInt(req.query.year, 1);
  if (req.query.active === '1') filter.active = { $ne: false };
  const { skip, limit } = paginationParams(req.query, { defaultSize: 500, maxSize: 500 });
  const [sections, total] = await Promise.all([
    Section.find(filter).sort({ year: 1, name: 1 }).skip(skip).limit(limit).lean(),
    Section.countDocuments(filter),
  ]);
  return sendList(res, req, sections.map(serializeSection), total, 'sections');
}));

router.post('/sections', MANAGE, asyncHandler(async (req, res) => {
  const name = normalizeName(req.body.name).toUpperCase();
  const year = toPositiveInt(req.body.year, NaN);
  if (!name) return sendErr(res, req, 'Section name is required.', 400);
  if (Number.isNaN(year) || year < 1 || year > 10) return sendErr(res, req, 'A valid year (1-10) is required.', 400);

  const { status, message, doc: program } = await loadScoped(Program, req, req.body.program_id ?? req.body.programId, 'programme');
  if (status) return sendErr(res, req, message, status);

  let branchId = null;
  if (req.body.branch_id ?? req.body.branchId) {
    const r = await loadScoped(Branch, req, req.body.branch_id ?? req.body.branchId, 'branch');
    if (r.status) return sendErr(res, req, r.message, r.status);
    branchId = r.doc._id;
  }
  const doc = await Section.create({
    collegeId: program.collegeId,
    programId: program._id,
    branchId,
    name,
    year,
    capacity: toPositiveInt(req.body.capacity, 60),
    active: req.body.active === undefined ? true : Boolean(req.body.active),
  });
  return res.status(201).json(serializeSection(doc));
}));

router.put('/sections/:id', MANAGE, asyncHandler(async (req, res) => {
  const { status, message, doc } = await loadScoped(Section, req, req.params.id, 'section');
  if (status) return sendErr(res, req, message, status);
  const $set = {};
  if (req.body.name !== undefined) $set.name = normalizeName(req.body.name).toUpperCase();
  if (req.body.year !== undefined) $set.year = toPositiveInt(req.body.year, doc.year);
  if (req.body.capacity !== undefined) $set.capacity = toPositiveInt(req.body.capacity, doc.capacity);
  if (req.body.active !== undefined) $set.active = Boolean(req.body.active);
  const updated = await Section.findByIdAndUpdate(doc._id, { $set }, { new: true });
  return res.json(serializeSection(updated));
}));

// ── Subjects (stored in `courses` collection for full parity) ─────────────────
router.get('/subjects', READ, asyncHandler(async (req, res) => {
  const filter = { ...collegeFilter(req) };
  if (req.query.session_id || req.query.sessionId) filter.sessionIds = oid(req.query.session_id || req.query.sessionId);
  if (req.query.program_id || req.query.programId) filter.programId = oid(req.query.program_id || req.query.programId);
  if (req.query.branch_id || req.query.branchId) filter.branchId = oid(req.query.branch_id || req.query.branchId);
  if (req.query.year) filter.year = toPositiveInt(req.query.year, 1);
  if (req.query.semester) filter.semester = toPositiveInt(req.query.semester, 1);
  if (req.query.active === '1') filter.active = { $ne: false };
  if (req.query.q) {
    const rx = { $regex: escapeRegex(req.query.q), $options: 'i' };
    filter.$and = [{ $or: [{ name: rx }, { code: rx }] }];
  }

  const canon = canonicalRole(req.user.role);
  if (canon === 'faculty') {
    const assigns = await FacultyAssignment.find({ ...collegeFilter(req), facultyId: req.user._id, active: { $ne: false } }).select('courseId').lean();
    const direct = await Course.find({ ...collegeFilter(req), facultyId: req.user._id }).select('_id').lean();
    const ids = bothForms([...assigns.map((a) => a.courseId), ...direct.map((d) => d._id)]);
    filter._id = { $in: ids };
  } else if (canon === 'student') {
    const enrs = await CourseEnrollment.find({ ...collegeFilter(req), studentId: { $in: bothForms([req.user._id]) } }).select('courseId').lean();
    filter._id = { $in: bothForms(enrs.map((e) => e.courseId)) };
  }

  const { skip, limit } = paginationParams(req.query, { defaultSize: 500, maxSize: 500 });
  const [subjects, total] = await Promise.all([
    Course.find(filter).sort({ semester: 1, name: 1 }).skip(skip).limit(limit).lean(),
    Course.countDocuments(filter),
  ]);
  return sendList(res, req, subjects.map(serializeSubject), total, 'subjects');
}));

router.post('/subjects', MANAGE, asyncHandler(async (req, res) => {
  const name = normalizeName(req.body.name);
  const code = normalizeName(req.body.code).toUpperCase();
  if (!name) return sendErr(res, req, 'Subject name is required.', 400);
  if (!code) return sendErr(res, req, 'Subject code is required.', 400);

  const collegeId = resolveCollegeForMutation(req);
  if (!collegeId) return sendErr(res, req, 'Select a college first.', 400);

  const dupe = await Course.findOne({ collegeId, code }).lean();
  if (dupe) return sendErr(res, req, `Subject code ${code} already exists in this college.`, 409);

  const { status, message, doc: program } = await loadScoped(Program, req, req.body.program_id ?? req.body.programId, 'programme');
  if (status) return sendErr(res, req, message, status);

  let branch = null;
  if (req.body.branch_id ?? req.body.branchId) {
    const r = await loadScoped(Branch, req, req.body.branch_id ?? req.body.branchId, 'branch');
    if (r.status) return sendErr(res, req, r.message, r.status);
    if (String(r.doc.programId) !== String(program._id)) {
      return sendErr(res, req, 'That branch does not belong to the selected programme.', 400);
    }
    branch = r.doc;
  }

  const year = toPositiveInt(req.body.year, NaN);
  const semester = toPositiveInt(req.body.semester, NaN);
  if (Number.isNaN(year) || year < 1 || year > 10) return sendErr(res, req, 'A valid academic year (1-10) is required.', 400);
  if (Number.isNaN(semester) || semester < 1 || semester > 12) return sendErr(res, req, 'A valid semester (1-12) is required.', 400);

  const subjectType = String(req.body.subject_type || req.body.subjectType || 'theory').toLowerCase();
  if (!SUBJECT_TYPES.includes(subjectType)) {
    return sendErr(res, req, `Subject type must be one of: ${SUBJECT_TYPES.join(', ')}.`, 400);
  }

  const credits = req.body.credits !== undefined && req.body.credits !== '' ? Number(req.body.credits) : 3;
  const doc = await Course.create({
    collegeId,
    name,
    code,
    department: branch?.name || program.name,
    programId: program._id,
    branchId: branch?._id || null,
    year,
    semester,
    subjectType,
    credits: Number.isNaN(credits) ? 3 : credits,
    facultyId: oid(req.body.faculty_id ?? req.body.facultyId) || null,
    sessionIds: Array.isArray(req.body.session_ids ?? req.body.sessionIds)
      ? (req.body.session_ids ?? req.body.sessionIds).map(oid).filter(Boolean)
      : [],
    active: req.body.active === undefined ? true : Boolean(req.body.active),
  });
  return res.status(201).json(serializeSubject(doc));
}));

router.put('/subjects/:id', MANAGE, asyncHandler(async (req, res) => {
  const { status, message, doc } = await loadScoped(Course, req, req.params.id, 'subject');
  if (status) return sendErr(res, req, message, status);

  const $set = {};
  if (req.body.name !== undefined) $set.name = normalizeName(req.body.name);
  if (req.body.code) $set.code = normalizeName(req.body.code).toUpperCase();
  if (req.body.year !== undefined) $set.year = toPositiveInt(req.body.year, doc.year);
  if (req.body.semester !== undefined) $set.semester = toPositiveInt(req.body.semester, doc.semester);
  if (req.body.credits !== undefined) $set.credits = Number(req.body.credits);
  if (req.body.subject_type || req.body.subjectType) $set.subjectType = String(req.body.subject_type || req.body.subjectType).toLowerCase();
  if (req.body.active !== undefined) $set.active = Boolean(req.body.active);
  const updated = await Course.findByIdAndUpdate(doc._id, { $set }, { new: true });
  return res.json(serializeSubject(updated));
}));

// ── Faculty Assignments ──────────────────────────────────────────────────────
router.get('/assignments', authorize('college_admin', 'super_admin', 'faculty'), asyncHandler(async (req, res) => {
  const filter = { ...collegeFilter(req) };
  if (canonicalRole(req.user.role) === 'faculty') filter.facultyId = req.user._id;
  if (req.query.active !== '0') filter.active = { $ne: false };
  if (req.query.session_id || req.query.sessionId) filter.sessionId = oid(req.query.session_id || req.query.sessionId);

  const { skip, limit } = paginationParams(req.query, { defaultSize: 500, maxSize: 500 });
  const [rows, total] = await Promise.all([
    FacultyAssignment.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    FacultyAssignment.countDocuments(filter),
  ]);

  const [courses, faculty, sections] = await Promise.all([
    Course.find({ _id: { $in: rows.map((r) => r.courseId) } }).select('name code').lean(),
    User.find({ _id: { $in: rows.map((r) => r.facultyId) } }).select('name').lean(),
    Section.find({ _id: { $in: rows.map((r) => r.sectionId) } }).select('name').lean(),
  ]);
  const courseMap = new Map(courses.map((c) => [String(c._id), c]));
  const facultyMap = new Map(faculty.map((f) => [String(f._id), f]));
  const sectionMap = new Map(sections.map((s) => [String(s._id), s]));

  return sendList(res, req, rows.map((r) => serializeAssignment(r, courseMap, facultyMap, sectionMap)), total, 'assignments');
}));

router.post('/assignments', MANAGE, asyncHandler(async (req, res) => {
  const sessionId = oid(req.body.session_id ?? req.body.sessionId);
  const courseId = oid(req.body.course_id ?? req.body.courseId);
  const facultyId = oid(req.body.faculty_id ?? req.body.facultyId);
  const sectionId = oid(req.body.section_id ?? req.body.sectionId);
  if (!sessionId || !courseId || !facultyId || !sectionId) {
    return sendErr(res, req, 'sessionId, courseId, facultyId, and sectionId are required.', 400);
  }

  const [sRes, cRes, fRes, secRes] = await Promise.all([
    loadScoped(AcademicSession, req, sessionId, 'academic session'),
    loadScoped(Course, req, courseId, 'subject'),
    loadScoped(User, req, facultyId, 'faculty member'),
    loadScoped(Section, req, sectionId, 'section'),
  ]);
  for (const r of [sRes, cRes, fRes, secRes]) {
    if (r.status) return sendErr(res, req, r.message, r.status);
  }

  const facultyCanon = canonicalRole(fRes.doc.role);
  if (facultyCanon !== 'faculty' && facultyCanon !== 'college_admin') {
    return sendErr(res, req, 'Assignments can only be given to faculty members.', 400);
  }

  const exact = await FacultyAssignment.findOne({
    sessionId, courseId, sectionId, facultyId, active: { $ne: false }, ...collegeFilter(req),
  }).lean();
  if (exact) return sendErr(res, req, 'This faculty member is already assigned to that subject and section.', 409);

  const settings = await getAcademicSettings(req);
  if (settings.allowCoTeaching === false) {
    const conflict = await FacultyAssignment.findOne({
      sessionId, courseId, sectionId, facultyId: { $ne: facultyId }, active: { $ne: false }, ...collegeFilter(req),
    }).lean();
    if (conflict) return sendErr(res, req, `${cRes.doc.name} is already taught in this section by another faculty member.`, 409);
  }

  const doc = await FacultyAssignment.create({
    collegeId: sRes.doc.collegeId || cRes.doc.collegeId,
    sessionId,
    courseId,
    sectionId,
    facultyId,
    programId: cRes.doc.programId || null,
    branchId: cRes.doc.branchId || secRes.doc.branchId || null,
    year: cRes.doc.year || secRes.doc.year || null,
    semester: cRes.doc.semester || null,
    active: true,
  });

  await Course.updateOne({ _id: courseId, facultyId: null }, { $set: { facultyId } });

  return res.status(201).json(serializeAssignment(
    doc,
    new Map([[String(cRes.doc._id), cRes.doc]]),
    new Map([[String(fRes.doc._id), fRes.doc]]),
    new Map([[String(secRes.doc._id), secRes.doc]])
  ));
}));

router.put('/assignments/:id', MANAGE, asyncHandler(async (req, res) => {
  const { status, message, doc } = await loadScoped(FacultyAssignment, req, req.params.id, 'assignment');
  if (status) return sendErr(res, req, message, status);
  const $set = {};
  if (req.body.active !== undefined) $set.active = Boolean(req.body.active);
  if (req.body.faculty_id || req.body.facultyId) $set.facultyId = oid(req.body.faculty_id || req.body.facultyId);
  const updated = await FacultyAssignment.findByIdAndUpdate(doc._id, { $set }, { new: true }).lean();
  return res.json({ ok: true, id: String(updated._id), active: updated.active !== false });
}));

router.delete('/assignments/:id', MANAGE, asyncHandler(async (req, res) => {
  const { status, message, doc } = await loadScoped(FacultyAssignment, req, req.params.id, 'assignment');
  if (status) return sendErr(res, req, message, status);
  await FacultyAssignment.findByIdAndUpdate(doc._id, { $set: { active: false } });
  return res.json({ ok: true });
}));

// ── Enrollments & Promotion ──────────────────────────────────────────────────
router.get('/enrollments', READ, asyncHandler(async (req, res) => {
  const filter = { ...collegeFilter(req) };
  if (canonicalRole(req.user.role) === 'student') filter.studentId = req.user._id;
  if (req.query.session_id || req.query.sessionId) filter.sessionId = oid(req.query.session_id || req.query.sessionId);
  if (req.query.program_id || req.query.programId) filter.programId = oid(req.query.program_id || req.query.programId);
  if (req.query.year) filter.year = toPositiveInt(req.query.year, 1);
  if (req.query.semester) filter.semester = toPositiveInt(req.query.semester, 1);

  const { skip, limit } = paginationParams(req.query, { defaultSize: 500, maxSize: 500 });
  const [rows, total] = await Promise.all([
    StudentEnrollment.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    StudentEnrollment.countDocuments(filter),
  ]);
  const items = rows.map((r) => ({
    id: String(r._id),
    student_id: String(r.studentId),
    session_id: String(r.sessionId),
    program_id: String(r.programId),
    branch_id: r.branchId ? String(r.branchId) : null,
    section_id: r.sectionId ? String(r.sectionId) : null,
    year: r.year,
    semester: r.semester,
    status: r.status,
  }));
  return sendList(res, req, items, total, 'enrollments');
}));

router.post('/enrollments', MANAGE, asyncHandler(async (req, res) => {
  const sessionId = oid(req.body.session_id ?? req.body.sessionId);
  const programId = oid(req.body.program_id ?? req.body.programId);
  const year = toPositiveInt(req.body.year, NaN);
  const semester = toPositiveInt(req.body.semester, NaN);
  const rawStudentIds = Array.isArray(req.body.studentIds) ? req.body.studentIds : [];

  if (!sessionId || !programId) return sendErr(res, req, 'Select an academic session and programme.', 400);
  if (Number.isNaN(year) || Number.isNaN(semester)) return sendErr(res, req, 'Valid year and semester are required.', 400);
  if (!rawStudentIds.length || rawStudentIds.length > 500) return sendErr(res, req, 'Select 1 to 500 students.', 400);

  const sRes = await loadScoped(AcademicSession, req, sessionId, 'academic session');
  if (sRes.status) return sendErr(res, req, sRes.message, sRes.status);
  const pRes = await loadScoped(Program, req, programId, 'programme');
  if (pRes.status) return sendErr(res, req, pRes.message, pRes.status);

  const branchId = oid(req.body.branch_id ?? req.body.branchId) || null;
  const sectionId = oid(req.body.section_id ?? req.body.sectionId) || null;
  const cf = collegeFilter(req);

  let created = 0;
  let skipped = 0;
  for (const raw of rawStudentIds) {
    const sid = oid(raw);
    if (!sid) return sendErr(res, req, 'One or more student ids are invalid.', 400);
    const stu = await User.findOne({ _id: sid, ...cf }).select('role').lean();
    if (!stu) return sendErr(res, req, 'One or more students were not found in this college.', 404);
    if (canonicalRole(stu.role) !== 'student') return sendErr(res, req, 'Only students can be enrolled.', 400);

    const existing = await StudentEnrollment.findOne({
      studentId: sid, sessionId, year, semester, sectionId, status: { $ne: 'inactive' }, ...cf,
    }).lean();
    if (existing) {
      skipped += 1;
      continue;
    }
    await StudentEnrollment.create({
      collegeId: pRes.doc.collegeId,
      studentId: sid,
      sessionId,
      programId,
      branchId,
      year,
      semester,
      sectionId,
      status: 'active',
    });
    created += 1;
  }
  return res.status(201).json({ created, skipped, total: rawStudentIds.length });
}));

router.delete('/enrollments/:id', MANAGE, asyncHandler(async (req, res) => {
  const { status, message, doc } = await loadScoped(StudentEnrollment, req, req.params.id, 'enrollment');
  if (status) return sendErr(res, req, message, status);
  await StudentEnrollment.findByIdAndUpdate(doc._id, { $set: { status: 'inactive' } });
  return res.json({ ok: true, id: String(doc._id), status: 'inactive' });
}));

router.post('/enrollments/promote', MANAGE, asyncHandler(async (req, res) => {
  const sessionId = oid(req.body.session_id ?? req.body.sessionId);
  const toYear = toPositiveInt(req.body.to_year ?? req.body.toYear, NaN);
  const toSemester = toPositiveInt(req.body.to_semester ?? req.body.toSemester, NaN);
  const rawStudentIds = Array.isArray(req.body.studentIds) ? req.body.studentIds : [];
  if (!sessionId || Number.isNaN(toYear) || Number.isNaN(toSemester) || !rawStudentIds.length) {
    return sendErr(res, req, 'sessionId, toYear, toSemester, and studentIds are required.', 400);
  }
  const toSectionId = oid(req.body.to_section_id ?? req.body.toSectionId) || null;
  const cf = collegeFilter(req);
  const now = nowIso();
  let promoted = 0;
  let alreadyAtTarget = 0;

  for (const raw of rawStudentIds) {
    const studentId = oid(raw);
    if (!studentId) return sendErr(res, req, 'One or more student ids are invalid.', 400);
    const target = await StudentEnrollment.findOne({
      studentId, sessionId, year: toYear, semester: toSemester, status: { $ne: 'inactive' }, ...cf,
    }).lean();
    if (target) {
      alreadyAtTarget += 1;
      continue;
    }
    const current = await StudentEnrollment.findOne({ studentId, sessionId, status: 'active', ...cf })
      .sort({ year: -1, semester: -1 }).lean();
    if (!current) continue;

    await StudentEnrollment.findByIdAndUpdate(current._id, {
      $set: {
        status: 'promoted',
        promotedAt: now,
        promotedTo: { year: toYear, semester: toSemester, sectionId: toSectionId },
      },
    });
    await StudentEnrollment.create({
      collegeId: current.collegeId,
      studentId,
      sessionId: current.sessionId,
      programId: current.programId,
      branchId: current.branchId || null,
      year: toYear,
      semester: toSemester,
      sectionId: toSectionId,
      status: 'active',
      promotedFrom: { year: current.year, semester: current.semester, sectionId: current.sectionId || null },
    });
    promoted += 1;
  }
  return res.json({ promoted, already_at_target: alreadyAtTarget, total: rawStudentIds.length });
}));

router.post('/enrollments/subjects', MANAGE, asyncHandler(async (req, res) => {
  const programId = oid(req.body.program_id ?? req.body.programId);
  const year = toPositiveInt(req.body.year, NaN);
  const semester = toPositiveInt(req.body.semester, NaN);
  if (Number.isNaN(year) || Number.isNaN(semester)) {
    return sendErr(res, req, 'Valid year and semester are required.', 400);
  }
  const cf = collegeFilter(req);

  let courseIds = [];
  if (Array.isArray(req.body.courseIds) && req.body.courseIds.length) {
    for (const raw of req.body.courseIds) {
      const r = await loadScoped(Course, req, raw, 'subject');
      if (r.status) return sendErr(res, req, r.message, r.status);
      courseIds.push(r.doc._id);
    }
  } else {
    if (!programId) return sendErr(res, req, 'Select a programme (or pass courseIds explicitly).', 400);
    const docs = await Course.find({ programId, year, semester, active: { $ne: false }, ...cf }).select('_id').lean();
    if (!docs.length) return sendErr(res, req, 'No active subjects found for that year and semester.', 404);
    courseIds = docs.map((d) => d._id);
  }

  let studentOids = [];
  if (Array.isArray(req.body.studentIds) && req.body.studentIds.length) {
    studentOids = req.body.studentIds.map(oid).filter(Boolean);
  } else {
    const query = { status: 'active', year, semester, ...cf };
    if (req.body.session_id || req.body.sessionId) query.sessionId = oid(req.body.session_id || req.body.sessionId);
    if (programId) query.programId = programId;
    if (req.body.branch_id || req.body.branchId) query.branchId = oid(req.body.branch_id || req.body.branchId);
    if (req.body.section_id || req.body.sectionId) query.sectionId = oid(req.body.section_id || req.body.sectionId);
    const rows = await StudentEnrollment.find(query).select('studentId').lean();
    studentOids = Array.from(new Set(rows.map((r) => String(r.studentId)))).map(oid).filter(Boolean);
    if (!studentOids.length) return sendErr(res, req, 'No students found in that class structure.', 404);
  }

  const collegeId = resolveCollegeForMutation(req);
  const sessionId = oid(req.body.session_id ?? req.body.sessionId) || null;
  let created = 0;
  let skipped = 0;

  for (const studentId of studentOids) {
    for (const courseId of courseIds) {
      const existing = await CourseEnrollment.findOne({
        studentId: { $in: bothForms([studentId]) },
        courseId: { $in: bothForms([courseId]) },
      }).lean();
      if (existing) {
        skipped += 1;
        continue;
      }
      await CourseEnrollment.create({ collegeId, studentId, courseId, sessionId });
      created += 1;
    }
  }
  return res.status(201).json({ created, skipped, students: studentOids.length, subjects: courseIds.length });
}));

// ── Academic Settings ────────────────────────────────────────────────────────
router.get('/settings', MANAGE, asyncHandler(async (req, res) => {
  return res.json(await getAcademicSettings(req));
}));

router.put('/settings', MANAGE, asyncHandler(async (req, res) => {
  const collegeId = oid(req.collegeId || req.user.collegeId);
  if (!collegeId) return sendErr(res, req, 'No college is linked to this account.', 400);

  const settings = await getAcademicSettings(req);
  if (req.body.allowCoTeaching !== undefined) settings.allowCoTeaching = Boolean(req.body.allowCoTeaching);
  if (req.body.attendanceCorrectionWindowDays !== undefined && req.body.attendanceCorrectionWindowDays !== null) {
    const days = toPositiveInt(req.body.attendanceCorrectionWindowDays, NaN);
    if (Number.isNaN(days) || days < 0 || days > 3650) {
      return sendErr(res, req, 'Correction window must be between 0 and 3650 days.', 400);
    }
    settings.attendanceCorrectionWindowDays = days;
  }

  await College.findByIdAndUpdate(collegeId, { $set: { settings } });
  return res.json(settings);
}));

module.exports = router;
