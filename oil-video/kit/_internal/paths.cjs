const {resolve}=require("node:path");
const root=resolve(__dirname,"..");
if(process.env.OIL_KIT_ROOT && process.env.OIL_KIT_ROOT!==root)throw Error("Mismatched kit root");
module.exports=root;
