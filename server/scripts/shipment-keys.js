// Local maintenance only. Review dry-run count, then rerun with --apply.
require('dotenv').config();
const uri=process.env.DATABASE_URL||'';
if(!/^mongodb:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/[\w-]+$/.test(uri)) throw Error('Only a local MongoDB URI without options is allowed');
const {prisma}=require('../utils/dbConnector');
async function main(){
 const where={OR:[{idempotencyKey:null},{idempotencyKey:{isSet:false}}]};
 console.log('Records without keys:',await prisma.shipment.count({where}));
 if(!process.argv.includes('--apply'))return;
 for(;;){
   const rows=await prisma.shipment.findMany({where,take:100,select:{id:true}});
   if(!rows.length) break;
   for(const {id} of rows)await prisma.shipment.updateMany({where:{...where,id},data:{idempotencyKey:'legacy-'+id}});
 }
 await prisma.$runCommandRaw({createIndexes:'Shipment',indexes:[
   {name:'shipment_intent',key:{userId:1,idempotencyKey:1},unique:true}]});
}
main().catch(()=>{process.exitCode=1;console.error('Backfill failed')}).finally(()=>prisma.$disconnect());
