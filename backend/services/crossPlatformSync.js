const mongoose = require('mongoose');

/**
 * Vishva ERP — Cross-Platform Data Harmonization & Bidirectional Synchronization Service
 * 
 * Ensures that data written by the Web Platform (Mongoose ODM) is mirrored into collections
 * and schemas expected by the Mobile Platform (Native MongoDB Driver), and vice-versa,
 * enabling both clients to share the exact same database without collisions.
 */

function getCollection(name) {
  if (!mongoose.connection || !mongoose.connection.db) return null;
  return mongoose.connection.db.collection(name);
}

// ── 1. Hostel Lifecycle Synchronization ──────────────────────────────────────
async function syncHostelAllocationToMobile(data) {
  try {
    const col = getCollection('hostel_allocations');
    if (!col) return;
    const { collegeId, hostelId, studentId, roomNumber, bedNumber = 'Bed-1', status = 'active' } = data;
    if (!collegeId || !studentId) return;

    await col.updateOne(
      { collegeId, studentId },
      {
        $set: {
          collegeId,
          hostelId,
          studentId,
          room: roomNumber || 'Auto-assigned',
          bed: bedNumber,
          status,
          startDate: new Date().toISOString().slice(0, 10),
          updatedAt: new Date().toISOString(),
        },
      },
      { upsert: true }
    );
  } catch (err) {
    console.warn('[CrossPlatformSync] Hostel allocation sync warning:', err.message);
  }
}

async function syncHostelDeallocationToMobile(data) {
  try {
    const col = getCollection('hostel_allocations');
    if (!col) return;
    const { collegeId, studentId, hostelId } = data;
    const filter = { collegeId, studentId, status: 'active' };
    if (hostelId) filter.hostelId = hostelId;

    await col.updateOne(
      filter,
      {
        $set: {
          status: 'inactive',
          endDate: new Date().toISOString().slice(0, 10),
          updatedAt: new Date().toISOString(),
        },
      }
    );
  } catch (err) {
    console.warn('[CrossPlatformSync] Hostel deallocation sync warning:', err.message);
  }
}

// ── 2. Academic Hierarchy Synchronization (Programs & Courses) ────────────────
async function syncProgramToMobile(program) {
  try {
    const col = getCollection('programs');
    if (!col || !program) return;
    await col.updateOne(
      { collegeId: program.collegeId, code: program.code },
      {
        $set: {
          _id: program._id,
          collegeId: program.collegeId,
          name: program.name,
          code: program.code,
          department: program.department,
          duration: program.duration || 4,
          totalSemesters: program.totalSemesters || 8,
          isActive: program.isActive !== false,
          updatedAt: new Date().toISOString(),
        },
      },
      { upsert: true }
    );
  } catch (err) {
    console.warn('[CrossPlatformSync] Program sync warning:', err.message);
  }
}

async function syncSubjectToMobile(subject) {
  try {
    const col = getCollection('courses'); // In mobile, subjects live in `courses` collection
    if (!col || !subject) return;
    await col.updateOne(
      { collegeId: subject.collegeId, code: subject.code },
      {
        $set: {
          _id: subject._id,
          collegeId: subject.collegeId,
          programId: subject.courseId,
          name: subject.name,
          code: subject.code,
          semester: subject.semester ? String(subject.semester) : '1',
          credits: subject.credits || 3,
          facultyId: subject.facultyId || null,
          type: subject.type || 'theory',
          isActive: subject.isActive !== false,
          updatedAt: new Date().toISOString(),
        },
      },
      { upsert: true }
    );
  } catch (err) {
    console.warn('[CrossPlatformSync] Subject sync warning:', err.message);
  }
}

// ── 3. Timetable Synchronization ─────────────────────────────────────────────
async function syncTimetableToMobile(slot) {
  try {
    const col = getCollection('timetable_slots');
    if (!col || !slot) return;
    await col.updateOne(
      {
        collegeId: slot.collegeId,
        courseId: slot.subjectId,
        dayOfWeek: slot.dayOfWeek,
        startTime: slot.startTime,
      },
      {
        $set: {
          _id: slot._id,
          collegeId: slot.collegeId,
          courseId: slot.subjectId, // Mobile references subjects by courseId
          programId: slot.courseId,
          facultyId: slot.facultyId || null,
          dayOfWeek: slot.dayOfWeek,
          startTime: slot.startTime,
          endTime: slot.endTime,
          room: slot.room || 'TBD',
          updatedAt: new Date().toISOString(),
        },
      },
      { upsert: true }
    );
  } catch (err) {
    console.warn('[CrossPlatformSync] Timetable sync warning:', err.message);
  }
}

// ── 4. Notices & Announcements Synchronization ───────────────────────────────
async function syncNoticeToMobile(notice) {
  try {
    const col = getCollection('announcements');
    if (!col || !notice) return;
    await col.updateOne(
      { _id: notice._id },
      {
        $set: {
          _id: notice._id,
          collegeId: notice.collegeId,
          title: notice.title,
          body: notice.content,
          audience: notice.targetRoles?.includes('all') ? 'all' : (notice.targetRoles?.[0] || 'all'),
          createdById: notice.createdBy,
          createdAt: notice.createdAt || new Date().toISOString(),
        },
      },
      { upsert: true }
    );
  } catch (err) {
    console.warn('[CrossPlatformSync] Notice sync warning:', err.message);
  }
}

// ── 5. Live Classes Synchronization ──────────────────────────────────────────
async function syncLiveSessionToMobile(session) {
  try {
    const col = getCollection('live_sessions');
    if (!col || !session) return;
    await col.updateOne(
      { _id: session._id },
      {
        $set: {
          _id: session._id,
          collegeId: session.collegeId,
          courseId: session.subjectId,
          title: session.title || 'Live Lecture',
          roomName: session.roomName,
          status: session.status || 'scheduled',
          scheduledAt: session.scheduledAt || new Date().toISOString(),
          facultyId: session.facultyId,
        },
      },
      { upsert: true }
    );
  } catch (err) {
    console.warn('[CrossPlatformSync] Live session sync warning:', err.message);
  }
}

module.exports = {
  syncHostelAllocationToMobile,
  syncHostelDeallocationToMobile,
  syncProgramToMobile,
  syncSubjectToMobile,
  syncTimetableToMobile,
  syncNoticeToMobile,
  syncLiveSessionToMobile,
};
