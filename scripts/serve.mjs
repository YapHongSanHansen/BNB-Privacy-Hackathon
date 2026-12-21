import { nearHandler } from "../integrations/near/server.mjs";
import { parseEnv } from "node:util";
import { prices } from "./prices.mjs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
const files = new Map([["/encrypt.worker.js",["encrypt.worker.js","text/javascript"]],["/", ["index.html","text/html"]], ["/styles.css", ["styles.css","text/css"]], ["/main.js",["main.js","text/javascript"]]]);
export const server = createServer(async (req,res) => {
  if(req.url?.startsWith("/api/near/")){
    let token=process.env.NEAR_1CLICK_JWT;
    if (!token && req.url==="/api/near/quote") {
      try {token=parseEnv(await readFile(new URL("../.env", import.meta.url),"utf8")).NEAR_1CLICK_JWT;} catch { token=""; }
    }
    return nearHandler(req,res,token);
  }
  if (req.method==="GET" && req.url==="/api/prices") {
    const result=await prices();
    res.writeHead(result.status, {"Content-Type":"application/json; charset=utf-8", "Cache-Control":"no-store",
      "X-Content-Type-Options":"nosniff", "Cross-Origin-Resource-Policy":"same-origin"});
    return res.end(JSON.stringify(result));
  }
  const file = files.get(req.url);
  if (!file || req.method !== "GET") return res.writeHead(404).end();
  try {
    const body = await readFile(new URL("../apps/web/dist/site/" + file[0],import.meta.url));
    res.writeHead(200, {"Content-Type":file[1]+"; charset=utf-8", "X-Content-Type-Options":"nosniff",
      "Cache-Control":"no-store","Referrer-Policy":"no-referrer", "X-Frame-Options":"DENY"});
    res.end(body);
  } catch { res.writeHead(500).end("Build the app first."); }
});
if (import.meta.main) server.listen(4173,"127.0.0.1",()=>console.log("Vaultide http://127.0.0.1:4173/"));
