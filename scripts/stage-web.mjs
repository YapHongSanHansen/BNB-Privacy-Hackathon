// Build an isolated public distribution. Never deploy from the workspace root.
import {readFileSync,writeFileSync,mkdirSync,copyFileSync,readdirSync} from "node:fs";
import {build} from "esbuild";
import {parseEnv} from "node:util";
const root="dist/vaultide-bnb";
mkdirSync(root+"/api/near",{recursive:true});
const site=["index.html","styles.css","main.js","encrypt.worker.js"];
for(const file of site)copyFileSync("apps/web/dist/site/"+file,root+"/"+file);
const json=(file,value)=>writeFileSync(root+"/"+file,JSON.stringify(value,null,2));
json("package.json",{name:"vaultide-bnb",private:true,type:"module",engines:{node:"24.x"}});
json("vercel.json",{headers:[{source:"/(.*)",headers:[
  {key:"Referrer-Policy",value:"no-referrer"},{key:"X-Frame-Options",value:"DENY"},
  {key:"X-Content-Type-Options",value:"nosniff"},{key:"Permissions-Policy",value:"camera=(), microphone=(), geolocation=()"}]}]});
const functions={
  "prices":`import {prices} from "./scripts/prices.mjs";
    export default async function handler(req,res){
      if(req.method!=="GET")return res.status(405).end();
      const data=await prices();
      if(data.status===200)res.setHeader("Cache-Control","public, max-age=0, s-maxage=45");
      res.status(data.status).json(data);
    }`,
  "near/tokens":`import {nearHandler} from "./integrations/near/server.mjs";export default nearHandlerWrapper; async function nearHandlerWrapper(req,res){return nearHandler(req,res,"");}`,
  "near/quote":`export default function handler(req,res){res.status(503).json({error:"Private NEAR quotes are available only on a configured local instance."});}`
};
for(const [path,contents] of Object.entries(functions))await build({stdin:{contents,resolveDir:process.cwd()},bundle:true,platform:"node",format:"esm",target:"node24",outfile:root+"/api/"+path+".mjs"});
const files=new Set([...site,"package.json","vercel.json",...Object.keys(functions).map(p=>"api/"+p+".mjs")]);
const env=parseEnv(readFileSync(".env","utf8"));
for(const rel of readdirSync(root,{recursive:true,withFileTypes:false})){
  const file=rel.replaceAll("\\","/");
  if(["api","api/near",".vercel"].includes(file)||file.startsWith(".vercel/"))continue;
  if(!files.has(file))throw Error("Unexpected file in staging folder");
  const body=readFileSync(root+"/"+file,"utf8");
  if(Object.entries(env).some(([k,v])=>/KEY|TOKEN|JWT|SECRET/.test(k)&&v.length>10&&body.includes(v.replace(/^0x/,""))))throw Error("Refusing to deploy a credential.");
}
console.log("Public bundle checked.",files.size,"files. Wallet keys and local environment excluded.");
