const fs=require("fs");const [mapPath,inPath,outPath,dir]=process.argv.slice(2);
const {SourceMapConsumer}=require(require.resolve("source-map",{paths:[dir]}));
const raw=JSON.parse(fs.readFileSync(mapPath,"utf8"));
(async()=>{const c=await new SourceMapConsumer(raw);const out={};
for(const [l,col] of JSON.parse(fs.readFileSync(inPath,"utf8"))){const p=c.originalPositionFor({line:+l,column:+col-1});out[`${l}:${col}`]=p;}
fs.writeFileSync(outPath,JSON.stringify(out));if(c.destroy)c.destroy();console.log(Object.keys(out).length,"line/col frames");})();
