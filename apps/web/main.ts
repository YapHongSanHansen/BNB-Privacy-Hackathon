import {BrowserProvider,JsonRpcProvider,getAddress,type JsonRpcSigner,type Eip1193Provider} from "ethers";
import {ZamaSDK} from "@zama-fhe/sdk";
import {createConfig} from "@zama-fhe/sdk/ethers";
import {bscTestnet} from "@zama-fhe/sdk/chains";
import {web} from "@zama-fhe/sdk/web";
import {initHidden} from "./hidden.ts";
import {initPrivacy} from "./privacy.ts";
import {initAllocation} from "./allocation.ts";
import {initBridge} from "./bridge.ts";
import {initDex} from "./dex.ts";
import {initPlanner} from "./planner.ts";
import {initRoutes} from "./routes.ts";

type Injected=Eip1193Provider & {on?(event:string,action:()=>void):void};
type Address=`0x${string}`;
const el=(id:string)=>document.getElementById(id)!;
const connect=el("connect") as HTMLButtonElement;
const message=el("toolMessage");
let provider:BrowserProvider,signer:JsonRpcSigner,wallet:Address,sdk:ZamaSDK;
const app=initHidden(el("payments"),()=>({wallet,provider,signer,sdk}));
const observer=new JsonRpcProvider("https://bsc-testnet-dataseed.bnbchain.org",97,{batchMaxCount:1});
initPrivacy(el("privacy"),observer);
const tools=document.querySelectorAll<HTMLButtonElement>("[data-tool]");
let publicReady=false;
function show(page:string){
  if(page==="publicTools"&&!publicReady){
    initPlanner();initDex(el("dex"));initAllocation(el("allocation"));initBridge(el("bridge"));initRoutes(el("near"));
    publicReady=true;
  }
  for(const choice of tools){
    const active=choice.dataset.tool===page;
    el(choice.dataset.tool!).hidden=!active;
    choice.setAttribute("aria-pressed",String(active));
  }
  window.scrollTo(0,0);
}
for(const choice of tools)choice.onclick=()=>show(choice.dataset.tool!);
if(location.hash==="#privacy")show("privacy");
connect.onclick=async()=>{
  if(wallet){location.reload();return;}
  const eth=(window as Window&{ethereum?:Injected}).ethereum;
  if(!eth){message.textContent="Open Vaultide in a browser with a wallet that supports BSC testnet.";return;}
  connect.disabled=true;
  message.textContent="Connecting to BSC testnet…";
  try{
    await eth.request({method:"eth_requestAccounts"});
    if(await eth.request({method:"eth_chainId"})!=="0x61")
      await eth.request({method:"wallet_switchEthereumChain",params:[{chainId:"0x61"}]});
    provider=new BrowserProvider(eth,97,{cacheTimeout:-1});
    if((await provider.getNetwork()).chainId!==97n)throw Error();
    signer=await provider.getSigner();
    sdk=new ZamaSDK(createConfig({signer,permitTTL:1,chains:[bscTestnet],relayers:{97:web({offloadWorker:"/encrypt.worker.js"})}}));
    wallet=getAddress(signer.address) as Address;
    connect.textContent=wallet.slice(0,6)+"…"+wallet.slice(-4)+" · Disconnect";
    eth.on?.("accountsChanged",()=>location.reload());
    eth.on?.("chainChanged",()=>location.reload());
    message.textContent="";
    app();
  }catch{message.textContent="Could not connect. Check your wallet and select BSC testnet (97).";}
  finally{connect.disabled=false;}
};
window.addEventListener("hashchange",()=>{if(location.hash.startsWith("#request"))location.reload();});
window.addEventListener("pageshow",event=>{if(event.persisted)location.reload();});
