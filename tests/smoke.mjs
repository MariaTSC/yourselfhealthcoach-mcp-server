// Smoke test: bundles src/index.ts with the esbuild that ships with wrangler,
// then calls the Worker's fetch handler directly. No network and no deployment.
import { build } from "esbuild";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(await mkdtemp(join(tmpdir(), "yshc-smoke-")), "worker.mjs");
await build({ entryPoints: [join(root, "src/index.ts")], bundle: true, format: "esm", platform: "neutral", outfile: out, logLevel: "error" });
const worker = (await import(pathToFileURL(out).href)).default;

const BASE = "https://example-worker.test";
let passed = 0;
const failures = [];
function check(name, cond, detail = "") {
  if (cond) { passed++; console.log("PASS  " + name); }
  else { failures.push(name + (detail ? " (" + detail + ")" : "")); console.log("FAIL  " + name + (detail ? "  " + detail : "")); }
}
const call = (path, init) => worker.fetch(new Request(BASE + path, init));
const cors = (res) => res.headers.get("access-control-allow-origin") === "*";
let rpcId = 0;
async function rpc(method, params, id = ++rpcId) {
  const msg = { jsonrpc: "2.0", method };
  if (id !== null) msg.id = id;
  if (params !== undefined) msg.params = params;
  const res = await call("/mcp", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify(msg) });
  const bodyText = await res.text();
  let body = null;
  try { body = bodyText ? JSON.parse(bodyText) : null; } catch {}
  return { res, body };
}

const UTM = "utm_source=mcp&utm_medium=ai_assistant&utm_campaign=yshc_mcp";
const DIRECT_EMAIL = ["patty", "yourselfhealthcoach.com"].join("@");
const SPEAKING_FORM = "https://yourselfhealthcoach.com/book-patty/";
const COACHING_FORM = "https://yourselfhealthcoach.com/mental-strength-training/";
const GENERAL_FORM = "https://yourselfhealthcoach.com/contact/";
const allText = [];

// GET routes
const getRoutes = [
  ["/", "text/html"],
  ["/health", "application/json"],
  ["/.well-known/mcp/server-card.json", "application/json"],
  ["/llms.txt", "text/plain"],
  ["/llms-full.txt", "text/plain"],
  ["/openapi.json", "application/json"],
  ["/privacy", "text/html"],
  ["/api/services", "application/json"],
  ["/api/service-areas", "application/json"],
  ["/api/faq", "application/json"],
  ["/api/overview", "application/json"],
  ["/robots.txt", "text/plain"],
];
for (const [p, type] of getRoutes) {
  const res = await call(p);
  const body = await res.text();
  allText.push(body);
  check("GET " + p + " returns 200", res.status === 200, "status " + res.status);
  check("GET " + p + " content-type " + type, (res.headers.get("content-type") || "").startsWith(type), res.headers.get("content-type"));
  check("GET " + p + " has CORS header", cors(res));
  check("GET " + p + " mentions the business", /Self-Health Coach|your-self-health-coach|User-agent/.test(body));
}

// Content checks
const home = await (await call("/")).text();
check("Landing page uses Drive brand kit midnight #14032A", home.includes("#14032A"));
check("Landing page uses Drive brand kit royal #5A3090 and gold #C9AE55", home.includes("#5A3090") && home.includes("#C9AE55") && home.includes("#F8F6F1"));
const llms = await (await call("/llms.txt")).text();
const llmsFull = await (await call("/llms-full.txt")).text();
check("llms.txt starts with H1", llms.startsWith("# Your Self-Health Coach™"));
check("llms-full.txt includes FAQ section", llmsFull.includes("## Frequently asked questions") && llmsFull.includes("Who is Patty Durell?"));
check("llms.txt links use live workerUrl", llms.includes("https://yourselfhealthcoach-mcp-server.thescalingcompany.workers.dev/mcp"));
const openapi = await (await call("/openapi.json")).json();
check("openapi.json is OpenAPI 3.1", openapi.openapi === "3.1.0");
check("openapi.json lists the 4 API routes", ["/api/services", "/api/service-areas", "/api/faq", "/api/overview"].every((p) => openapi.paths[p]));
const services = await (await call("/api/services")).json();
check("/api/services returns 3 services", Array.isArray(services.services) && services.services.length === 3);
const areas = await (await call("/api/service-areas")).json();
check("/api/service-areas mentions United States and virtual", /United States/.test(JSON.stringify(areas)) && /virtual/i.test(JSON.stringify(areas)));
const faq = await (await call("/api/faq")).json();
check("/api/faq returns FAQs with sources", faq.faq.length >= 10 && faq.faq.every((f) => f.question && f.answer && f.source));
const faqFiltered = await (await call("/api/faq?topic=speaking")).json();
check("/api/faq?topic=speaking filters results", faqFiltered.filteredBy === "speaking" && faqFiltered.count > 0 && faqFiltered.count < faq.count);
const overview = await (await call("/api/overview")).json();
check("/api/overview has contact page and no email field", !("email" in overview.contact) && overview.contact.contactUrl.startsWith("https://yourselfhealthcoach.com/contact/"));
check("/api/overview routes inquiries to the three website forms", overview.contact.inquiryForms?.speaking?.formUrl === SPEAKING_FORM + "?" + UTM && overview.contact.inquiryForms?.coaching?.formUrl === COACHING_FORM + "?" + UTM && overview.contact.inquiryForms?.general?.formUrl === GENERAL_FORM + "?" + UTM, JSON.stringify(overview.contact));
const card = await (await call("/.well-known/mcp/server-card.json")).json();
check("server card lists 4 tools and streamable-http", card.tools.length === 4 && card.transport.type === "streamable-http");
const nf = await call("/does-not-exist");
check("Unknown route returns 404", nf.status === 404);
const head = await call("/health", { method: "HEAD" });
check("HEAD /health returns 200", head.status === 200);

// CORS preflight
for (const p of ["/mcp", "/", "/api/overview"]) {
  const res = await call(p, { method: "OPTIONS", headers: { Origin: "https://client.example", "Access-Control-Request-Method": "POST" } });
  check("OPTIONS " + p + " preflight returns 204 with CORS", res.status === 204 && cors(res) && /POST/.test(res.headers.get("access-control-allow-methods") || ""));
}

// MCP
for (const v of ["2025-03-26", "2024-11-05"]) {
  const { res, body } = await rpc("initialize", { protocolVersion: v, capabilities: {}, clientInfo: { name: "smoke", version: "0" } });
  allText.push(JSON.stringify(body));
  check("MCP initialize " + v + " echoes protocol version", res.status === 200 && body?.result?.protocolVersion === v, JSON.stringify(body));
  check("MCP initialize " + v + " advertises tools capability", !!body?.result?.capabilities?.tools);
  check("MCP initialize response is JSON-RPC 2.0", body?.jsonrpc === "2.0");
}
{
  const { body } = await rpc("initialize", { protocolVersion: "2099-01-01" });
  check("MCP initialize with unknown version falls back to 2025-03-26", body?.result?.protocolVersion === "2025-03-26");
}
{
  const { res } = await rpc("notifications/initialized", undefined, null);
  check("MCP notifications/initialized returns 202 with no body", res.status === 202 && (await res.text()) === "");
}
{
  const { res, body } = await rpc("ping");
  check("MCP ping returns empty result", res.status === 200 && body?.result && Object.keys(body.result).length === 0);
}
{
  const { body } = await rpc("tools/list");
  const names = (body?.result?.tools || []).map((t) => t.name);
  allText.push(JSON.stringify(body));
  check("MCP tools/list returns exactly the 4 tools", JSON.stringify(names.sort()) === JSON.stringify(["get_business_faq", "get_business_overview_and_contact", "get_service_areas", "get_services"]), names.join(","));
  check("MCP tools are marked read-only", (body?.result?.tools || []).every((t) => t.annotations?.readOnlyHint === true));
}
for (const name of ["get_services", "get_service_areas", "get_business_faq", "get_business_overview_and_contact"]) {
  const { res, body } = await rpc("tools/call", { name, arguments: {} });
  const t = body?.result?.content?.[0]?.text || "";
  allText.push(JSON.stringify(body));
  let parsed = null;
  try { parsed = JSON.parse(t); } catch {}
  check("MCP tools/call " + name + " returns text content", res.status === 200 && body?.result?.content?.[0]?.type === "text" && parsed !== null);
  check("MCP tools/call " + name + " returns structuredContent", !!body?.result?.structuredContent);
}
{
  const { body } = await rpc("tools/call", { name: "get_business_faq", arguments: { topic: "book" } });
  check("MCP get_business_faq accepts topic argument", /book/i.test(body?.result?.content?.[0]?.text || ""));
}
{
  const { body } = await rpc("tools/call", { name: "delete_everything", arguments: {} });
  check("MCP tools/call unknown tool returns -32602", body?.error?.code === -32602);
}
{
  const { body } = await rpc("resources/list");
  check("MCP unknown method returns -32601", body?.error?.code === -32601);
}
{
  const res = await call("/mcp", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{not json" });
  const body = await res.json();
  check("MCP invalid JSON returns parse error -32700", res.status === 400 && body?.error?.code === -32700);
}
{
  const res = await call("/mcp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify([{ jsonrpc: "2.0", id: 90, method: "ping" }, { jsonrpc: "2.0", method: "notifications/initialized" }]) });
  const body = await res.json();
  check("MCP batch returns only responses to requests", Array.isArray(body) && body.length === 1 && body[0].id === 90);
}
{
  const res = await call("/mcp", { method: "GET" });
  check("GET /mcp returns 405", res.status === 405);
}

// Content rules
const joined = allText.join("\n");
const emails = [...new Set(joined.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || [])];
check("No email address appears in any output", emails.length === 0, emails.join(","));
check("No direct business email appears in any output", !joined.toLowerCase().includes(DIRECT_EMAIL));
check("No mailto: link appears in any output", !/mailto:/i.test(joined));
check("No Instagram references", !/instagram/i.test(joined));
check("No agency legacy names", !/\bHDS\b|\bDBA\b/.test(joined));
check("No em dashes in output", !joined.includes("\u2014"));
check("Trademark marks present", joined.includes("Your Self-Health Coach™") && joined.includes("Mental Strength Training™") && joined.includes("Positive Intelligence®") && joined.includes("High-Intensity Safe Strength Training®"));

// UTM tracking checks
const SITE_RE = /https:\/\/(?:www\.)?yourselfhealthcoach\.com(?:\/[^\s"'<>)\\\]\]]*)?/g;
function untracked(body) {
  const decoded = body.replace(/&amp;/g, "&");
  return (decoded.match(SITE_RE) || []).filter((u) => !u.includes(UTM));
}
function siteCount(body) {
  return (body.replace(/&amp;/g, "&").match(SITE_RE) || []).length;
}
for (const p of ["/", "/privacy", "/llms.txt", "/llms-full.txt", "/openapi.json", "/.well-known/mcp/server-card.json", "/api/overview", "/api/services", "/api/service-areas", "/api/faq"]) {
  const body = await (await call(p)).text();
  const bad = untracked(body);
  check("UTM: every yourselfhealthcoach.com link in GET " + p + " is tracked", bad.length === 0 && (p === "/api/service-areas" || siteCount(body) > 0), bad.slice(0, 3).join(" ") + " links=" + siteCount(body));
}
{
  const body = await (await call("/")).text();
  check("UTM: landing page HTML writes ampersands as &amp;", body.includes("https://yourselfhealthcoach.com/?utm_source=mcp&amp;utm_medium=ai_assistant&amp;utm_campaign=yshc_mcp") && !body.includes("utm_source=mcp&utm_medium"));
  check("UTM: landing page contact link is tracked", body.includes('href="https://yourselfhealthcoach.com/contact/?utm_source=mcp&amp;utm_medium=ai_assistant&amp;utm_campaign=yshc_mcp"'));
}
{
  const body = await (await call("/llms.txt")).text();
  check("UTM: llms.txt website and contact lines are tracked", body.includes("- Website: https://yourselfhealthcoach.com/?" + UTM) && body.includes("- Contact page: https://yourselfhealthcoach.com/contact/?" + UTM));
}
{
  const o = await (await call("/openapi.json")).json();
  check("UTM: openapi.json contact url is tracked and has no email", o.info.contact.url === "https://yourselfhealthcoach.com/contact/?" + UTM && !("email" in o.info.contact));
}
{
  const { body } = await rpc("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "smoke", version: "0" } });
  const t = JSON.stringify(body);
  check("UTM: MCP initialize instructions link is tracked", siteCount(t) > 0 && untracked(t).length === 0);
}
for (const name of ["get_services", "get_service_areas", "get_business_faq", "get_business_overview_and_contact"]) {
  const { body } = await rpc("tools/call", { name, arguments: {} });
  const t = body?.result?.content?.[0]?.text || "";
  let parsed = null;
  try { parsed = JSON.parse(t); } catch {}
  const outer = JSON.stringify(body);
  const bad = untracked(outer);
  check("UTM: MCP tools/call " + name + " text is valid JSON and every site link is tracked", parsed !== null && bad.length === 0 && (name === "get_service_areas" || siteCount(t) > 0), bad.slice(0, 3).join(" ") + " links=" + siteCount(t));
  const st = JSON.stringify(body?.result?.structuredContent || {});
  check("UTM: MCP tools/call " + name + " structuredContent site links are tracked", untracked(st).length === 0);
}
// Direct email removal: every route and MCP output must omit the email and mailto:, and route to the forms.
const SPEAK_T = SPEAKING_FORM + "?" + UTM, COACH_T = COACHING_FORM + "?" + UTM, GEN_T = GENERAL_FORM + "?" + UTM;
const noEmail = (b) => !b.toLowerCase().includes(DIRECT_EMAIL) && !/mailto:/i.test(b);
const hasForms = (b) => { const d = b.replace(/&amp;/g, "&"); return d.includes(SPEAK_T) && d.includes(COACH_T) && d.includes(GEN_T); };
for (const p of ["/", "/privacy", "/llms.txt", "/llms-full.txt", "/openapi.json", "/.well-known/mcp/server-card.json", "/health", "/api/overview", "/api/services", "/api/service-areas", "/api/faq"]) {
  const body = await (await call(p)).text();
  check("No email: GET " + p + " omits the direct email and mailto:", noEmail(body));
  check("Forms: GET " + p + " links the three UTM-tracked inquiry forms", hasForms(body), body.length + " bytes");
}
for (const p of ["/robots.txt"]) {
  const res = await call(p);
  check("No email: GET " + p + " returns 200 and omits the direct email and mailto:", res.status === 200 && noEmail(await res.text()));
}
{
  const { body } = await rpc("tools/list");
  check("No email: MCP tools/list omits the direct email and mailto:", noEmail(JSON.stringify(body)));
  check("No email: tool descriptions no longer mention a public business email", !/email/i.test(JSON.stringify(body?.result?.tools || []).replace(/email list/gi, "")));
}
{
  const { body } = await rpc("initialize", { protocolVersion: "2025-03-26" });
  check("No email: MCP initialize omits the direct email and mailto:", noEmail(JSON.stringify(body)));
}
for (const [name, args] of [["get_services", {}], ["get_service_areas", {}], ["get_business_faq", {}], ["get_business_faq", { topic: "contact" }], ["get_business_overview_and_contact", {}]]) {
  const { body } = await rpc("tools/call", { name, arguments: args });
  const t = JSON.stringify(body);
  check("No email: MCP tools/call " + name + (args.topic ? " (topic " + args.topic + ")" : "") + " omits the direct email and mailto:", noEmail(t));
  check("Forms: MCP tools/call " + name + (args.topic ? " (topic " + args.topic + ")" : "") + " returns the three UTM-tracked inquiry forms", hasForms(t));
}

console.log("\n" + passed + " passed, " + failures.length + " failed");
if (failures.length) { console.log(failures.map((f) => " - " + f).join("\n")); process.exit(1); }
