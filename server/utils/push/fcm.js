const admin = require('firebase-admin');
const fs = require('fs');
const path = require('path');

let initialized = false;

function initFirebase() {
  if (initialized) return;

  try {
    const filePath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;

    if (!filePath) {
      console.warn("⚠️ FIREBASE_SERVICE_ACCOUNT_PATH missing. Push will not work.");
      return;
    }

    const fullPath = path.isAbsolute(filePath)
      ? filePath
      : path.join(process.cwd(), filePath);

    if (!fs.existsSync(fullPath)) {
      console.warn(`⚠️ Firebase service account file not found at: ${fullPath}`);
      return;
    }

    const serviceAccount = JSON.parse(fs.readFileSync(fullPath, 'utf-8'));

    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
    });

    initialized = true;
    console.log("✅ Firebase Admin initialized successfully");
  } catch (err) {
    console.error("❌ Firebase init error:", err.message);
  }
}

async function sendPushToTokens(tokens, payload) {
  initFirebase();

  if (!initialized) {
    return { successCount: 0, failureCount: 0, skipped: true };
  }

  if (!tokens || tokens.length === 0) {
    return { successCount: 0, failureCount: 0 };
  }

  const chunkSize = 500;
  let successCount = 0;
  let failureCount = 0;
  const successfulTokens = [];

  for (let i = 0; i < tokens.length; i += chunkSize) {
    const chunk = tokens.slice(i, i + chunkSize);

    const message = {
      tokens: chunk,
      notification: {
        title: payload.title,
        body: payload.body,
      },
      data: payload.data || {},
    };

    let response;
    try {
      response = await admin.messaging().sendEachForMulticast(message);
    } catch {
      failureCount += chunk.length;
      continue;
    }
    response.responses.forEach((r, index) => {
      if (r.success && r.messageId) successfulTokens.push(chunk[index]);
    });

    successCount += response.successCount;
    failureCount += response.failureCount;
  }

  return { successCount, failureCount, successfulTokens };
}

// FCM acceptance is per device, tracking rows are per user.
async function recordPushResults(prisma, notificationId, devices, result) {
  const accepted = new Set(result.successfulTokens || []);
  const users = new Set(devices.filter(d => accepted.has(d.token)).map(d => d.userId));
  const where = { notificationId, channel: 'push' };
  await prisma.deliveryTracking.updateMany({
    where: { ...where, userId: { notIn: [...users] } },
    data: { status: result.skipped ? 'skipped' : 'failed', sentAt: null }
  });
  if (users.size) await prisma.deliveryTracking.updateMany({
    where: { ...where, userId: { in: [...users] } },
    data: { status: 'sent', sentAt: new Date() }
  });
}

module.exports = { sendPushToTokens, recordPushResults };
