import { parseEnv } from "./config/env.js";
import { createLeadExtractor } from "./providers/fallback-lead-extractor.js";

const config = parseEnv(process.env);
const extractor = createLeadExtractor(config, {
  warn: (fields, message) => console.warn(message, fields),
});
const article = {
  title: "Acme Labs raises $3M seed round to build AI invoicing for freelancers",
  link: "https://example.com/acme-seed",
  contentSnippet:
    "Acme Labs (acmelabs.io), founded by Jane Doe and John Smith, raised a $3M seed round led by Example Ventures. The remote-first team plans to hire engineers across React and Node.",
};

const extracted = await extractor.extract(article);
console.log(JSON.stringify(extracted, null, 2));
console.log("This sample only exercises extraction; it does not save a lead or contact anyone.");
