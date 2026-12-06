const express = require('express');
const { protect } = require('../middleware/auth');
const { sameCollege } = require('../middleware/rbac');
const { getMyPreferences, updateMyPreferences, getChannelStatus, sendTestNotification } = require('../controllers/parentNotificationController');

const router = express.Router();
router.use(protect);
router.use(sameCollege);

router.get('/preferences', getMyPreferences);
router.put('/preferences', updateMyPreferences);
router.get('/channels', getChannelStatus);
router.post('/test', sendTestNotification);

module.exports = router;
