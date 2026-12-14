import { copiedGate, followups, layered } from "./local-identity-followup.ts";
const mutations = process.argv.includes("--mutations");
if (process.argv.includes("--constraints")) {
  await layered(mutations); await copiedGate("template", mutations);
} else if (process.argv.includes("--restore")) await copiedGate("restore", mutations);
else await followups(mutations);
