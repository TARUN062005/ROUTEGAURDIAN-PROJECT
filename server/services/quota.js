// @ts-check
// MongoDB serializes updates to a provider document across all app replicas.
/** @param {string} key @param {number} units @param {number[]} limits @param {any} [store] */
async function reserve(key,units,limits,store){
 if(!store && process.env.NODE_TEST_CONTEXT)return true;
 try {
   const db=store||require('../utils/dbConnector').prisma;
   const now=Date.now();
   const windows=[60000,3600000,86400000];
   const recent=ms=>({$filter:{input:{$ifNull:['$calls',[]]},as:'c',cond:{$gt:['$$c.at',now-ms]}}});
   const checks=limits.map((limit,i)=>({$lte:[{$sum:{$map:{input:recent(windows[i]),as:'c',in:'$$c.units'}}},limit-units]}));
   const update=updates=>db.$runCommandRaw({update:'ProviderBudget',updates});
   await update([{q:{_id:key},u:{$setOnInsert:{calls:[]}},upsert:true}]);
   const result=await update([{q:{_id:key,$expr:{$and:[...checks,{$lte:[{$ifNull:['$until',0]},now]}]}},
     u:[{$set:{calls:{$concatArrays:[recent(windows[limits.length-1]),[{at:now,units}]]}}}]}]);
   return result.n===1&&!result.writeErrors&&!result.writeConcernError;
 } catch {return false;}
}
async function cooldown(key,until){
 if(process.env.NODE_TEST_CONTEXT)return;
 await require('../utils/dbConnector').prisma.$runCommandRaw({update:'ProviderBudget',
    updates:[{q:{_id:key},u:{$max:{until}},upsert:true}]});
}
module.exports={reserve,cooldown};
