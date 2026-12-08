const mongoose = require('mongoose');
const asyncHandler = require('../middleware/asyncHandler');
const { Notification } = require('../models/Communication');
const User = require('../models/User');
const { paginate } = require('../utils/paginate');
const { emitNotification } = require('../utils/realtime');
const { isSuperAdmin } = require('../middleware/rbac');

const getNotifications = asyncHandler(async (req, res) => {
  const { page = 1, limit = 20, unreadOnly } = req.query;
  const query = { userId: req.user._id };
  if (!isSuperAdmin(req.user) && (req.collegeId || req.user.collegeId)) {
    query.$or = [
      { collegeId: req.collegeId || req.user.collegeId },
      { collegeId: String(req.collegeId || req.user.collegeId) },
      { collegeId: null },
      { collegeId: { $exists: false } },
    ];
  }
  if (unreadOnly === 'true') query.isRead = false;

  const result = await paginate(Notification, query, {
    page: parseInt(page),
    limit: parseInt(limit),
    sort: { createdAt: -1 },
  });

  const unreadCount = await Notification.countDocuments({ userId: req.user._id, isRead: false });

  if (req.clientDialect === 'android') {
    const items = result.data.map((n) => ({
      ...n,
      id: String(n._id),
      read_at: n.readAt || null,
      read: Boolean(n.isRead || n.readAt),
    }));
    res.setHeader('X-Total-Count', String(result.pagination.total));
    return res.json(items);
  }

  res.json({
    success: true,
    data: result.data,
    notifications: result.data,
    pagination: result.pagination,
    unreadCount,
  });
});

const createNotification = asyncHandler(async (req, res) => {
  const { userId, title, body, type, link } = req.body;
  if (!title || !body) {
    return res.status(400).json({ success: false, message: 'Title and body are required' });
  }

  // SEC-01 fix: never blindly target an arbitrary client-supplied userId across tenants.
  let targetUserId = req.user._id;
  let targetCollegeId = req.collegeId || req.user.collegeId || null;

  if (userId) {
    if (!mongoose.Types.ObjectId.isValid(String(userId))) {
      return res.status(400).json({ success: false, message: 'Invalid target userId' });
    }
    const targetFilter = isSuperAdmin(req.user)
      ? { _id: userId }
      : { _id: userId, collegeId: targetCollegeId };
    const targetUser = await User.findOne(targetFilter).select('_id collegeId').lean();
    if (!targetUser) {
      return res.status(403).json({ success: false, message: 'Access denied: target user not in your college' });
    }
    targetUserId = targetUser._id;
    targetCollegeId = targetUser.collegeId || targetCollegeId;
  }

  const notification = await Notification.create({
    userId: targetUserId,
    collegeId: targetCollegeId,
    title: String(title).trim(),
    body: String(body).trim(),
    type: type || 'info',
    link: link || null,
  });

  emitNotification(targetUserId, notification);
  if (req.io) {
    req.io.to(`user:${targetUserId}`).emit('notification', notification);
  }

  res.status(201).json({ success: true, notification });
});

const markAsRead = asyncHandler(async (req, res) => {
  const notification = await Notification.findOneAndUpdate(
    { _id: req.params.id, userId: req.user._id },
    { isRead: true, readAt: new Date() },
    { new: true }
  );
  if (!notification) return res.status(404).json({ success: false, message: 'Notification not found' });
  if (req.clientDialect === 'android') {
    const obj = notification.toObject();
    return res.json({ ...obj, id: String(obj._id), read_at: obj.readAt, read: true });
  }
  const unreadCount = await Notification.countDocuments({ userId: req.user._id, isRead: false });
  res.json({ success: true, notification, unreadCount });
});

const markAllAsRead = asyncHandler(async (req, res) => {
  await Notification.updateMany(
    { userId: req.user._id, isRead: false },
    { isRead: true, readAt: new Date() }
  );
  if (req.clientDialect === 'android') {
    return res.json({ ok: true });
  }
  res.json({ success: true, message: 'All notifications marked as read', unreadCount: 0 });
});

const deleteNotification = asyncHandler(async (req, res) => {
  const notification = await Notification.findOneAndDelete({
    _id: req.params.id,
    userId: req.user._id,
  });
  if (!notification) return res.status(404).json({ success: false, message: 'Notification not found' });
  const unreadCount = await Notification.countDocuments({ userId: req.user._id, isRead: false });
  res.json({ success: true, message: 'Notification deleted', unreadCount });
});

const sendSelfTestNotification = asyncHandler(async (req, res) => {
  const { title = 'System Notification', body = 'Real-time notifications are active and connected.', type = 'info', link = null } = req.body || {};

  const notification = await Notification.create({
    userId: req.user._id,
    collegeId: req.collegeId || req.user.collegeId || null,
    title: String(title).trim(),
    body: String(body).trim(),
    type: type || 'info',
    link,
  });

  emitNotification(req.user._id, notification);
  if (req.io) {
    req.io.to(`user:${req.user._id}`).emit('notification', notification);
  }

  const unreadCount = await Notification.countDocuments({ userId: req.user._id, isRead: false });

  res.status(201).json({ success: true, notification, unreadCount, message: 'Live notification dispatched' });
});

const broadcastNotifications = asyncHandler(async (req, res) => {
  const { title, body, targetRole = 'all', type = 'info' } = req.body || {};
  if (!title || !String(title).trim() || !body || !String(body).trim()) {
    return res.status(400).json({ success: false, message: 'Title and message body are required' });
  }

  const filter = { isActive: { $ne: false } };
  if (!isSuperAdmin(req.user) || req.collegeId || req.body?.collegeId) {
    const cid = req.collegeId || req.body?.collegeId || req.user.collegeId;
    if (cid) filter.collegeId = cid;
  }
  if (targetRole && targetRole !== 'all') {
    const roleMap = {
      student: ['student'],
      parent: ['parent'],
      faculty: ['faculty'],
      staff: ['accountant', 'librarian', 'warden', 'transport'],
    };
    const allowed = roleMap[targetRole];
    if (allowed) filter.role = { $in: allowed };
  }

  const recipients = await User.find(filter).select('_id collegeId').limit(2000).lean();
  if (!recipients.length) {
    return res.json({ success: true, sentCount: 0, message: 'No active users matched this target audience.' });
  }

  const docs = await Notification.insertMany(
    recipients.map((u) => ({
      userId: u._id,
      collegeId: u.collegeId || req.collegeId || req.user.collegeId || null,
      title: String(title).trim(),
      body: String(body).trim(),
      type: type || 'info',
      isRead: false,
      metadata: { broadcastBy: String(req.user._id), targetRole },
    }))
  );

  for (const doc of docs) {
    emitNotification(doc.userId, doc);
    if (req.io) {
      req.io.to(`user:${doc.userId}`).emit('notification', doc);
    }
  }

  return res.status(201).json({
    success: true,
    sentCount: docs.length,
    message: `Broadcast delivered in real time to ${docs.length} user(s).`,
  });
});

module.exports = {
  getNotifications,
  createNotification,
  markAsRead,
  markAllAsRead,
  deleteNotification,
  sendSelfTestNotification,
  broadcastNotifications,
};

