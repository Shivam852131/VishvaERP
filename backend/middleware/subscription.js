const Subscription = require('../models/Subscription');
const College = require('../models/College');
const { isCollegeAdmin } = require('./rbac');

const requireSubscription = async (req, res, next) => {
  // Only college administrators are subscription-gated. Every other role
  // (including super_admin / superadmin) passes straight through.
  if (!req.user || !isCollegeAdmin(req.user)) {
    return next();
  }

  try {
    const subscription = await Subscription.findOne({
      collegeId: req.user.collegeId,
      status: 'active',
      endDate: { $gt: new Date() },
    });

    if (!subscription) {
      const college = await College.findById(req.user.collegeId).select('planExpiry');
      if (college?.planExpiry && college.planExpiry > new Date()) {
        req.subscription = {
          status: 'active',
          collegeId: req.user.collegeId,
          endDate: college.planExpiry,
          source: 'college-plan-expiry',
        };
        return next();
      }

      return res.status(403).json({
        success: false,
        message: 'Active subscription required',
        code: 'SUBSCRIPTION_REQUIRED',
        subscriptionRequired: true,
      });
    }

    req.subscription = subscription;
    next();
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Subscription check failed' });
  }
};

module.exports = { requireSubscription };
