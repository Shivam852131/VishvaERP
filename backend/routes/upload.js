const express = require('express');
const { protect } = require('../middleware/auth');
const { sameCollege } = require('../middleware/rbac');
const {
  uploadImage: uploadImageMiddleware,
  uploadAny,
  singleUpload,
  arrayUpload,
  handleMulterError,
} = require('../middleware/upload');
const {
  uploadAvatar,
  uploadImage,
  uploadFile,
  uploadMultiple,
  deleteUpload,
} = require('../controllers/uploadController');

const router = express.Router();

router.use(protect);
router.use(sameCollege);

function optionalMultipartImage(req, res, next) {
  const ct = String(req.headers['content-type'] || '').toLowerCase();
  if (ct.includes('multipart/form-data')) {
    return singleUpload(uploadImageMiddleware)(req, res, (err) => {
      if (err) return handleMulterError(err, req, res, next);
      return next();
    });
  }
  return next();
}

// A single file may be posted under `file`, `image`, `photo` or `document`,
// or sent as base64 JSON `{ image, folder }` (Android compatibility).
router.post('/avatar', singleUpload(uploadImageMiddleware), handleMulterError, uploadAvatar);
router.post('/image', optionalMultipartImage, uploadImage);
router.post('/file', singleUpload(uploadAny), handleMulterError, uploadFile);
router.post('/multiple', arrayUpload(uploadAny, ['files', 'file', 'images'], 10), handleMulterError, uploadMultiple);
router.delete('/delete', deleteUpload);
router.post('/delete', deleteUpload);

module.exports = router;
