const { upload } = require('../config/upload');
const AppError = require('../utils/AppError');

/**
 * Single-file upload middleware used by the file and submission routes.
 * Wraps the shared multer instance (config/upload.js, which owns the 10 MB limit and the
 * PDF/JPEG/PNG/WebP allow-list) so that:
 *  - multer errors reach the error handler in the standard envelope, and
 *  - an empty file is rejected here instead of being stored as a zero-byte attachment.
 * Magic-byte checks stay in file.service.assertValidUpload, where the bytes are saved.
 */
function uploadSingle(field = 'file') {
  const handler = upload.single(field);
  return function handleUpload(req, res, next) {
    handler(req, res, (error) => {
      if (error) return next(error);
      if (req.file && req.file.size === 0) return next(new AppError('The uploaded file is empty.', 400));
      return next();
    });
  };
}

module.exports = { uploadSingle };
