import { followups } from "./local-identity-followup.ts";
await followups(process.argv.includes("--mutations"));
