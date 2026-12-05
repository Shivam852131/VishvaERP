const express = require('express');
const asyncHandler = require('../middleware/asyncHandler');
const { protect } = require('../middleware/auth');
const { authorize, requireCollegeAccess, collegeFilter, canonicalRole } = require('../middleware/rbac');
const Course = require('../models/Course');
const { Classroom, Schedule } = require('../models/Classroom');
const { CourseEnrollment, FacultyAssignment } = require('../models/AcademicStructure');
const { oid, bothForms, paginationParams, sendErr, sendList } = require('../utils/androidHelpers');

const classroomRouter = express.Router();
classroomRouter.use(protect, requireCollegeAccess);

classroomRouter.get('/', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const { skip, limit } = paginationParams(req.query, { defaultSize: 500, maxSize: 500 });
  const [classrooms, total] = await Promise.all([
    Classroom.find(cf).skip(skip).limit(limit).lean(),
    Classroom.countDocuments(cf),
  ]);

  const results = await Promise.all(classrooms.map(async (c) => {
    const scheduleCount = await Schedule.countDocuments({ classroomId: { $in: bothForms([c._id]) }, ...cf });
    return {
      id: String(c._id),
      name: c.name,
      building: c.building,
      capacity: c.capacity,
      lat: c.latitude,
      lng: c.longitude,
      radius_m: c.radius,
      beacons: c.beacons || [],
      wifi_bssids: c.wifiBssids || [],
      beacon_count: Array.isArray(c.beacons) ? c.beacons.length : 0,
      wifi_count: Array.isArray(c.wifiBssids) ? c.wifiBssids.length : 0,
      schedule_count: scheduleCount,
    };
  }));

  return sendList(res, req, results, total, 'classrooms');
}));

classroomRouter.post('/', authorize('college_admin', 'super_admin'), asyncHandler(async (req, res) => {
  if (!req.body?.name) return sendErr(res, req, 'Classroom name is required.', 400);
  const doc = await Classroom.create({
    collegeId: req.collegeId || req.user.collegeId,
    name: String(req.body.name).trim(),
    building: req.body.building || '',
    capacity: Number(req.body.capacity) || 40,
    beacons: Array.isArray(req.body.beacons) ? req.body.beacons : [],
    wifiBssids: Array.isArray(req.body.wifiBssids) ? req.body.wifiBssids : [],
    latitude: Number(req.body.latitude) || 0,
    longitude: Number(req.body.longitude) || 0,
    radius: Number(req.body.radius) || 25,
  });
  const out = { id: String(doc._id), ...doc.toObject() };
  return res.status(201).json(req.clientDialect === 'android' ? out : { success: true, classroom: out });
}));

classroomRouter.put('/:id', authorize('college_admin', 'super_admin'), asyncHandler(async (req, res) => {
  const id = oid(req.params.id);
  if (!id) return sendErr(res, req, 'Classroom not found.', 404);
  const update = {};
  for (const field of ['name', 'building', 'beacons', 'wifiBssids']) {
    if (req.body[field] !== undefined) update[field] = req.body[field];
  }
  for (const numField of ['capacity', 'latitude', 'longitude', 'radius']) {
    if (req.body[numField] !== undefined) update[numField] = Number(req.body[numField]);
  }
  const updated = await Classroom.findOneAndUpdate({ _id: id, ...collegeFilter(req) }, { $set: update }, { new: true }).lean();
  if (!updated) return sendErr(res, req, 'Classroom not found.', 404);
  const out = { id: String(updated._id), ...updated };
  return res.json(req.clientDialect === 'android' ? out : { success: true, classroom: out });
}));

classroomRouter.delete('/:id', authorize('college_admin', 'super_admin'), asyncHandler(async (req, res) => {
  const id = oid(req.params.id);
  if (!id) return sendErr(res, req, 'Classroom not found.', 404);
  const result = await Classroom.deleteOne({ _id: id, ...collegeFilter(req) });
  if (!result.deletedCount) return sendErr(res, req, 'Classroom not found.', 404);
  return res.json({ success: true, ok: true });
}));

const scheduleRouter = express.Router();
scheduleRouter.use(protect, requireCollegeAccess);

scheduleRouter.get('/', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const filter = { ...cf };
  const canon = canonicalRole(req.user.role);
  if (canon === 'student') {
    const enrs = await CourseEnrollment.find({ ...cf, studentId: { $in: bothForms([req.user._id]) } }).select('courseId').lean();
    filter.courseId = { $in: bothForms(enrs.map((e) => e.courseId)) };
  } else if (canon === 'faculty') {
    const [assigns, direct] = await Promise.all([
      FacultyAssignment.find({ ...cf, facultyId: req.user._id, active: { $ne: false } }).select('courseId').lean(),
      Course.find({ ...cf, facultyId: req.user._id }).select('_id').lean(),
    ]);
    filter.courseId = { $in: bothForms([...assigns.map((a) => a.courseId), ...direct.map((c) => c._id)]) };
  }

  const { skip, limit } = paginationParams(req.query, { defaultSize: 500, maxSize: 500 });
  const [schedules, total] = await Promise.all([
    Schedule.find(filter).skip(skip).limit(limit).lean(),
    Schedule.countDocuments(filter),
  ]);

  const cIds = bothForms(schedules.map((s) => s.courseId).filter(Boolean));
  const rIds = bothForms(schedules.map((s) => s.classroomId).filter(Boolean));
  const [courses, classrooms] = await Promise.all([
    cIds.length ? Course.find({ _id: { $in: cIds }, ...cf }).select('name code').lean() : [],
    rIds.length ? Classroom.find({ _id: { $in: rIds }, ...cf }).select('name').lean() : [],
  ]);
  const courseMap = new Map(courses.map((c) => [String(c._id), c]));
  const roomMap = new Map(classrooms.map((r) => [String(r._id), r]));

  const items = schedules.map((s) => {
    const c = courseMap.get(String(s.courseId));
    const r = roomMap.get(String(s.classroomId));
    return {
      id: String(s._id),
      course_id: String(s.courseId),
      course_name: c?.name || '',
      course_code: c?.code || '',
      classroom_id: String(s.classroomId),
      classroom_name: r?.name || '',
      day: s.dayOfWeek,
      start_time: s.startTime,
      end_time: s.endTime,
      semester: s.semester,
    };
  });
  return sendList(res, req, items, total, 'schedules');
}));

scheduleRouter.post('/', authorize('college_admin', 'super_admin'), asyncHandler(async (req, res) => {
  const courseId = oid(req.body.courseId || req.body.course_id);
  const classroomId = oid(req.body.classroomId || req.body.classroom_id);
  if (!courseId || !classroomId) return sendErr(res, req, 'courseId and classroomId are required.', 400);

  const cf = collegeFilter(req);
  const [course, classroom] = await Promise.all([
    Course.findOne({ _id: courseId, ...cf }).select('name code').lean(),
    Classroom.findOne({ _id: classroomId, ...cf }).select('name').lean(),
  ]);

  const doc = await Schedule.create({
    collegeId: req.collegeId || req.user.collegeId,
    courseId,
    classroomId,
    dayOfWeek: String(req.body.dayOfWeek || 'monday').toLowerCase(),
    startTime: req.body.startTime || '09:00',
    endTime: req.body.endTime || '10:00',
    semester: req.body.semester || 'current',
  });

  const out = {
    id: String(doc._id),
    course_id: String(courseId),
    course_name: course?.name || '',
    course_code: course?.code || '',
    classroom_id: String(classroomId),
    classroom_name: classroom?.name || '',
    day: doc.dayOfWeek,
    start_time: doc.startTime,
    end_time: doc.endTime,
    semester: doc.semester,
  };
  return res.status(201).json(req.clientDialect === 'android' ? out : { success: true, schedule: out });
}));

scheduleRouter.delete('/:id', authorize('college_admin', 'super_admin'), asyncHandler(async (req, res) => {
  const id = oid(req.params.id);
  if (!id) return sendErr(res, req, 'Schedule not found.', 404);
  const result = await Schedule.deleteOne({ _id: id, ...collegeFilter(req) });
  if (!result.deletedCount) return sendErr(res, req, 'Schedule not found.', 404);
  return res.json({ success: true, ok: true });
}));

module.exports = { classroomRouter, scheduleRouter };
