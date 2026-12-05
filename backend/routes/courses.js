const express = require('express');
const asyncHandler = require('../middleware/asyncHandler');
const { protect } = require('../middleware/auth');
const { authorize, requireCollegeAccess, collegeFilter, canonicalRole, isSuperAdmin } = require('../middleware/rbac');
const Course = require('../models/Course');
const User = require('../models/User');
const { FacultyAssignment, CourseEnrollment } = require('../models/AcademicStructure');
const { oid, bothForms, paginationParams, sendErr, sendList } = require('../utils/androidHelpers');

const router = express.Router();

function serializeCourse(course, facultyMap) {
  const faculty = facultyMap && course.facultyId ? facultyMap.get(String(course.facultyId)) : null;
  return {
    id: String(course._id),
    _id: course._id,
    code: course.code,
    name: course.name,
    department: course.department || undefined,
    credits: course.credits ?? 3,
    faculty_id: course.facultyId ? String(course.facultyId) : undefined,
    faculty_name: faculty ? faculty.name : undefined,
    semester: course.semester || undefined,
    year: course.year || undefined,
    collegeId: course.collegeId,
  };
}

router.use(protect, requireCollegeAccess);

router.get('/', asyncHandler(async (req, res) => {
  const filter = { ...collegeFilter(req) };
  const canon = canonicalRole(req.user.role);
  if (canon === 'faculty') {
    const assigns = await FacultyAssignment.find({ ...filter, facultyId: req.user._id, active: { $ne: false } }).select('courseId').lean();
    const direct = await Course.find({ ...filter, facultyId: req.user._id }).select('_id').lean();
    const ids = bothForms([...assigns.map((a) => a.courseId), ...direct.map((d) => d._id)]);
    if (ids.length) filter._id = { $in: ids };
  } else if (canon === 'student') {
    const enrs = await CourseEnrollment.find({ ...filter, studentId: { $in: bothForms([req.user._id]) } }).select('courseId').lean();
    if (enrs.length) filter._id = { $in: bothForms(enrs.map((e) => e.courseId)) };
  }

  const { skip, limit } = paginationParams(req.query, { defaultSize: 500, maxSize: 500 });
  const [courses, total] = await Promise.all([
    Course.find(filter).sort({ name: 1 }).skip(skip).limit(limit).lean(),
    Course.countDocuments(filter),
  ]);
  const fIds = courses.map((c) => c.facultyId).filter(Boolean);
  const faculty = fIds.length ? await User.find({ _id: { $in: fIds } }).select('name').lean() : [];
  const fMap = new Map(faculty.map((f) => [String(f._id), f]));

  return sendList(res, req, courses.map((c) => serializeCourse(c, fMap)), total, 'courses');
}));

router.post('/', authorize('college_admin', 'super_admin'), asyncHandler(async (req, res) => {
  const { code, name, department, credits, facultyId, faculty_id, semester, year } = req.body || {};
  if (!name || !code) return sendErr(res, req, 'Course code and name are required.', 400);

  const collegeId = isSuperAdmin(req.user)
    ? (oid(req.body?.collegeId) || oid(req.collegeId || req.user.collegeId))
    : oid(req.collegeId || req.user.collegeId);
  if (!collegeId) return sendErr(res, req, 'College context required.', 400);

  const fid = oid(facultyId || faculty_id) || null;
  const doc = await Course.create({
    collegeId,
    code: String(code).trim().toUpperCase(),
    name: String(name).trim(),
    department: department || 'General',
    credits: credits !== undefined ? Number(credits) : 3,
    facultyId: fid,
    semester: semester ? Number(semester) : undefined,
    year: year ? Number(year) : undefined,
    active: true,
  });

  const fMap = new Map();
  if (fid) {
    const f = await User.findById(fid).select('name').lean();
    if (f) fMap.set(String(fid), f);
  }
  const serialized = serializeCourse(doc, fMap);
  if (req.clientDialect === 'android') return res.status(201).json(serialized);
  return res.status(201).json({ success: true, course: serialized });
}));

router.put('/:id', authorize('college_admin', 'super_admin', 'faculty'), asyncHandler(async (req, res) => {
  const id = oid(req.params.id);
  if (!id) return sendErr(res, req, 'Invalid course id.', 404);
  const existing = await Course.findOne({ _id: id, ...collegeFilter(req) });
  if (!existing) return sendErr(res, req, 'Course not found.', 404);

  const $set = {};
  if (req.body.name !== undefined) $set.name = String(req.body.name).trim();
  if (req.body.code !== undefined) $set.code = String(req.body.code).trim().toUpperCase();
  if (req.body.department !== undefined) $set.department = req.body.department;
  if (req.body.credits !== undefined) $set.credits = Number(req.body.credits);
  if (req.body.semester !== undefined) $set.semester = Number(req.body.semester);
  if (req.body.year !== undefined) $set.year = Number(req.body.year);
  if (req.body.facultyId !== undefined || req.body.faculty_id !== undefined) {
    $set.facultyId = oid(req.body.facultyId ?? req.body.faculty_id) || null;
  }

  const updated = await Course.findByIdAndUpdate(id, { $set }, { new: true }).lean();
  const fMap = new Map();
  if (updated.facultyId) {
    const f = await User.findById(updated.facultyId).select('name').lean();
    if (f) fMap.set(String(updated.facultyId), f);
  }
  const serialized = serializeCourse(updated, fMap);
  if (req.clientDialect === 'android') return res.json(serialized);
  return res.json({ success: true, course: serialized });
}));

router.delete('/:id', authorize('college_admin', 'super_admin'), asyncHandler(async (req, res) => {
  const id = oid(req.params.id);
  if (!id) return sendErr(res, req, 'Invalid course id.', 404);
  const result = await Course.deleteOne({ _id: id, ...collegeFilter(req) });
  if (!result.deletedCount) return sendErr(res, req, 'Course not found.', 404);
  if (req.clientDialect === 'android') return res.json({ ok: true });
  return res.json({ success: true, ok: true });
}));

module.exports = router;
