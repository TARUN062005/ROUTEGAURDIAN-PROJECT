const { PrismaClient } = require('@prisma/client');
const dotenv = require('dotenv');

dotenv.config();

const prisma = new PrismaClient({
  log: process.env.NODE_ENV === 'development' 
    ? ['query', 'info', 'warn', 'error'] 
    : ['error'],
  errorFormat: 'pretty'
});

const ConnectDb = async () => {
  try {
    await prisma.$connect();
    await prisma.$runCommandRaw({ ping: 1 });
    return true;
  } catch {
    console.error('Database unavailable');
    return false;
  }
};

const DisconnectDb = async () => {
  try {
    await prisma.$disconnect();
    console.log('✅ Database disconnected');
  } catch (err) {
    console.error('❌ Error during database disconnect:', err);
    throw err;
  }
};

const testMongoDBConnection = async () => {
  try {
    const result = await prisma.$runCommandRaw({
      ping: 1
    });
    console.log('✅ MongoDB ping successful:', result);
    return true;
  } catch (err) {
    console.error('❌ MongoDB ping failed:', err.message);
    return false;
  }
};

process.on('SIGINT', async () => {
  await DisconnectDb();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  await DisconnectDb();
  process.exit(0);
});

module.exports = { 
  prisma, 
  ConnectDb, 
  DisconnectDb,
  testMongoDBConnection
};