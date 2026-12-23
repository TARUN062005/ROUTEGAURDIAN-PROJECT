const multer = require("multer");
const path = require("path");
const fs = require("fs");

const UPLOAD_DIR = path.join(__dirname, "..", "uploads");

// Ensure uploads directory exists
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const ALLOWED_EXTS = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];
const ALLOWED_MIMES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

// File type filter
const fileFilter = (req, file, cb) => {
  if (!file || !file.originalname || !file.mimetype) {
    return cb(new Error("Invalid file upload"), false);
  }

  const ext = path.extname(file.originalname).toLowerCase();
  const mime = file.mimetype.toLowerCase();

  if (!ALLOWED_EXTS.includes(ext) || !ALLOWED_MIMES.includes(mime)) {
    return cb(new Error("Dangerous file type blocked. Only JPEG, PNG, GIF, and WEBP images are allowed."), false);
  }

  cb(null, true);
};

// Multer instance
const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter,
  limits: {
    fileSize: 2 * 1024 * 1024, // 2MB
  },
});

function imageMatches(file) {
  const { buffer, mimetype } = file;
  const ext = path.extname(file.originalname).toLowerCase();
  const header = buffer.subarray(0, 12).toString('hex');
  if (ext === '.jpg' || ext === '.jpeg') return mimetype === 'image/jpeg' && header.startsWith('ffd8ff');
  if (ext === '.png') return mimetype === 'image/png' && header.startsWith('89504e470d0a1a0a');
  if (ext === '.gif') return mimetype === 'image/gif' && /^474946383[79]61/.test(header);
  return ext === '.webp' && mimetype === 'image/webp' && /^52494646.{8}57454250/.test(header);
}

exports.imageMatches = imageMatches;
exports.single = field => (req, res, next) => upload.single(field)(req, res, async error => {
  if (error || (req.file && !imageMatches(req.file))) return res.status(400).json({ error: 'Invalid image' });
  if (!req.file) return next();
  try {
    req.file.filename = 'profile_' + require('node:crypto').randomUUID() + path.extname(req.file.originalname).toLowerCase();
    await fs.promises.writeFile(path.join(UPLOAD_DIR, req.file.filename), req.file.buffer, { flag: 'wx' });
    next();
  } catch (err) { next(err); }
});
