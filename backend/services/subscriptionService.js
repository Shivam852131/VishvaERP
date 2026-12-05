const Subscription = require('../models/Subscription');
const College = require('../models/College');

const DEFAULT_TRIAL_DAYS = 30;

function buildTrialWindow(days = DEFAULT_TRIAL_DAYS) {
  const startDate = new Date();
  const endDate = new Date(startDate);
  endDate.setDate(endDate.getDate() + days);
  return { startDate, endDate };
}

async function ensureCollegeTrialSubscription(collegeId, plan = 'basic') {
  if (!collegeId) return null;

  const activeSubscription = await Subscription.findOne({
    collegeId,
    status: 'active',
    endDate: { $gt: new Date() },
  });
  if (activeSubscription) {
    return activeSubscription;
  }

  const { startDate, endDate } = buildTrialWindow();
  const subscription = await Subscription.create({
    collegeId,
    plan,
    amount: 0,
    currency: 'INR',
    status: 'active',
    startDate,
    endDate,
    billingCycle: 'monthly',
  });

  await College.findByIdAndUpdate(collegeId, { plan, planExpiry: endDate }, { runValidators: false });
  return subscription;
}

async function hasActiveCollegeAccess(collegeId) {
  if (!collegeId) return false;

  const activeSubscription = await Subscription.findOne({
    collegeId,
    status: 'active',
    endDate: { $gt: new Date() },
  }).select('_id');
  if (activeSubscription) {
    return true;
  }

  const college = await College.findById(collegeId).select('planExpiry');
  return Boolean(college?.planExpiry && college.planExpiry > new Date());
}

module.exports = {
  DEFAULT_TRIAL_DAYS,
  buildTrialWindow,
  ensureCollegeTrialSubscription,
  hasActiveCollegeAccess,
};
