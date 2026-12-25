const fs=require('node:fs');
const {createHash,randomUUID}=require('node:crypto');
const {parse}=require('csv-parse/sync');

exports.replace=(path,bytes,header)=>{
  const rows=parse(bytes,{columns:true,skip_empty_lines:true,bom:true,relax_quotes:true});
  if(rows.length<100 || !Object.hasOwn(rows[0],header)) throw Error('Unexpected reference data');
  const tmp=path+'.'+randomUUID()+'.tmp';
  try {
    fs.writeFileSync(tmp,bytes,{flag:'wx'});
    fs.renameSync(tmp,path);
  } finally { fs.rmSync(tmp,{force:true}); }
};
exports.metadata=(path,csv,days)=>{
  const modified=fs.statSync(path).mtime;
  return {version:createHash('sha256').update(csv).digest('hex').slice(0,16),
    fileModifiedAt:modified.toISOString(),sourceAsOf:null,
    refreshDue:Date.now()-modified.getTime()>days*86400000};
};
