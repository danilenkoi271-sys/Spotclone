#!/usr/bin/env node
// Usage: npm run set-password
//
// Prompts for your password with hidden input (twice), then prints an argon2id hash.
// - The password is never written to a file, never put in a command-line argument, never sent anywhere.
// - Paste the printed hash into the Supabase secret named PASSWORD_HASH
//   (Dashboard -> Edge Functions -> Secrets), or run the `supabase secrets set` line it prints.
import { argon2id } from "hash-wasm";
import { randomBytes } from "node:crypto";

const MIN_LENGTH = 8;

function readHidden(prompt) {
  return new Promise((resolve, reject) => {
    const { stdin, stdout } = process;
    if (!stdin.isTTY) return reject(new Error("Run this in an interactive terminal (input is hidden)."));
    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let value = "";
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n" || ch === "\u0004") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", onData);
          stdout.write("\n");
          return resolve(value);
        }
        if (ch === "\u0003") {
          stdin.setRawMode(false);
          stdout.write("\n");
          process.exit(130);
        }
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.on("data", onData);
  });
}

const password = await readHidden("New password: ");
if (password.length < MIN_LENGTH) {
  console.error(`Use at least ${MIN_LENGTH} characters (for a phone-friendly PIN, 8+ digits is recommended).`);
  process.exit(1);
}
const again = await readHidden("Repeat it:     ");
if (again !== password) {
  console.error("They don't match. Nothing was created.");
  process.exit(1);
}

// OWASP-recommended argon2id parameters (19 MiB, 3 passes, 1 lane): strong, and fast enough for Edge Functions.
const hash = await argon2id({
  password,
  salt: randomBytes(16),
  parallelism: 1,
  iterations: 3,
  memorySize: 19456,
  hashLength: 32,
  outputType: "encoded",
});

console.log("\nYour hash (safe to store as a secret; it cannot be reversed into the password):\n");
console.log(hash);
console.log("\nSet it in Supabase: Dashboard -> Edge Functions -> Secrets -> PASSWORD_HASH");
console.log("or with the CLI:\n");
console.log(`  supabase secrets set PASSWORD_HASH='${hash}'\n`);
