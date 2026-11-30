const ROLE_ALIASES = {
  college_admin: 'collegeAdmin',
  collegeAdmin: 'collegeAdmin',
  super_admin: 'superadmin',
  superadmin: 'superadmin',
  faculty: 'faculty',
  student: 'student',
  parent: 'parent',
  accountant: 'accountant',
  librarian: 'librarian',
  warden: 'warden',
  transport: 'transport',
};

const canonicalRole = (role) => {
  const value = String(role || '').trim();
  return ROLE_ALIASES[value] || value;
};

const authorize = (...roles) => {
  const allowed = new Set(roles.flatMap((r) => [r, ROLE_ALIASES[r] || r]));
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'Not authenticated' });
    }
    const userRole = canonicalRole(req.user.role);
    if (!allowed.has(userRole) && !allowed.has(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Role '${req.user.role}' is not authorized to access this resource`,
      });
    }
    next();
  };
};

// Ensure user can only access their own college's data
const sameCollege = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Not authenticated' });
  }

  const userRole = canonicalRole(req.user.role);
  if (userRole === 'superadmin') {
    const requested = req.params?.collegeId || req.body?.collegeId || req.query?.collegeId;
    if (requested) req.collegeId = requested;
    return next();
  }

  // Non-superadmin users MUST belong to a verified college
  if (!req.user.collegeId) {
    return res.status(403).json({
      success: false,
      message: 'Access denied: No college assigned to your account',
    });
  }

  const userCollegeIdStr = String(req.user.collegeId);
  const collegeIdParam = req.params?.collegeId || req.body?.collegeId || req.query?.collegeId;

  if (collegeIdParam && String(collegeIdParam) !== userCollegeIdStr) {
    return res.status(403).json({
      success: false,
      message: 'Access denied: college mismatch',
    });
  }

  // Bind tenant scope directly onto req for downstream controller usage
  req.collegeId = req.user.collegeId;
  next();
};

module.exports = { authorize, sameCollege, canonicalRole };
