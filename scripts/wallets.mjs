import { Wallet } from "ethers";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { fileURLToPath } from "node:url";

const configPath = fileURLToPath(new URL("../.env", import.meta.url));
export function readConfig() {
  return parseEnv(readFileSync(configPath, "utf8"));
}

export function wallets(env, provider) {
  function load(name) {
    const raw = env[name]?.trim();
    if (!raw) throw Error("Fill " + name + " in the local .env file.");
    try {
      if (!/^(0x)?[a-fA-F0-9]{64}$/.test(raw)) throw Error();
      return new Wallet(raw, provider);
    } catch {
      throw Error("Invalid " + name + ". Use a disposable testnet key.");
    }
  }
  const sender = load("DEPLOYER_PRIVATE_KEY");
  const recipient = load("RECIPIENT_PRIVATE_KEY");
  if (sender.address === recipient.address) throw Error("Use two different testnet wallets.");
  return { sender, recipient };
}

if (import.meta.main) {
  try {
    console.log("Config", configPath);
    const env = readConfig();
    const missing = ["DEPLOYER_PRIVATE_KEY", "RECIPIENT_PRIVATE_KEY"].filter(k => !env[k]?.trim());
    if (missing.length) throw Error("Missing or empty fields in the saved file: " + missing.join(", "));
    const {sender,recipient} = wallets(env);
    console.log("Vault owner", sender.address);
    console.log("Recipient", recipient.address);
  } catch (e) {
    console.error(e.code ? "Cannot open local .env." : e.message);
    process.exitCode = 1;
  }
}
