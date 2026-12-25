// Run once before enabling authentication. No automatic database mutations on startup.
const {prisma}=require('../utils/dbConnector');
prisma.$runCommandRaw({createIndexes:'OAuthNonce',indexes:[
  {key:{expiresAt:1},name:'oauth_expiry',expireAfterSeconds:0}
]}).catch(()=>{ console.error('TTL index failed'); process.exitCode=1; }).finally(()=>prisma.$disconnect());
