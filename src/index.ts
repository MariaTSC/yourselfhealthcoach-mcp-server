// Your Self-Health Coach™ Remote MCP Server, llms.txt and OpenAPI public data feed.
// Zero runtime dependencies. All facts come from ./business-config.json.
import config from "./business-config.json";

type Json = Record<string, unknown>;

const SUPPORTED_PROTOCOLS = ["2025-03-26", "2024-11-05"];
const LATEST_PROTOCOL = "2025-03-26";
const SERVER_NAME = "your-self-health-coach";
const SERVER_VERSION = "1.0.0";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, Mcp-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};

const biz = config.business;
const forms = biz.inquiryForms;

// Inquiry routing. Direct email is intentionally not published, so every inquiry goes through a
// website form that records the visit source.
function inquiryRouting() {
  return {
    speaking: { label: "Speaking, keynotes and workshops", formUrl: forms.speaking },
    coaching: { label: "Executive coaching and Mental Strength Training™", formUrl: forms.coaching },
    general: { label: "General inquiries, media and contact", formUrl: forms.general },
  };
}

function baseUrl(request: Request): string {
  const configured: string = config.workerUrl || "";
  if (configured && !configured.includes("PLACEHOLDER")) return configured.replace(/\/+$/, "");
  return new URL(request.url).origin;
}

function isPlaceholderUrl(): boolean {
  return !config.workerUrl || config.workerUrl.includes("PLACEHOLDER");
}

function withCors(res: Response): Response {
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS)) h.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=300", ...extra },
  });
}

function text(body: string, type = "text/plain; charset=utf-8", status = 200): Response {
  return new Response(body, { status, headers: { "Content-Type": type, "Cache-Control": "public, max-age=300" } });
}

function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ---------- UTM tracking for outbound website links ----------
// Every https://yourselfhealthcoach.com link shown to AI assistants and visitors carries these
// parameters so visits from MCP clients and AI assistants can be attributed in analytics.
const UTM_QUERY = "utm_source=mcp&utm_medium=ai_assistant&utm_campaign=yshc_mcp";
const SITE_URL_RE = /https:\/\/(?:www\.)?yourselfhealthcoach\.com(?:\/[^\s"'<>)\\\]\]]*)?/g;

function addUtm(url: string): string {
  if (/[?&]utm_source=/.test(url)) return url;
  let base = url;
  let hash = "";
  const i = url.indexOf("#");
  if (i >= 0) {
    base = url.slice(0, i);
    hash = url.slice(i);
  }
  return base + (base.includes("?") ? "&" : "?") + UTM_QUERY + hash;
}

// Rewrites site links in a rendered response body. In HTML, ampersands are written as &amp;.
function trackSiteLinks(body: string, html: boolean): string {
  return body.replace(SITE_URL_RE, (match) => {
    // Keep sentence punctuation that follows a link (for example a comma or period) outside the URL.
    const tail = match.match(/[.,;:!?]+$/)?.[0] ?? "";
    const m = tail ? match.slice(0, -tail.length) : match;
    const tracked = addUtm(m) + tail;
    return html ? tracked.replace(/&/g, "&amp;") : tracked;
  });
}

// ---------- Data payloads shared by MCP tools and REST routes ----------

function servicesPayload() {
  return {
    business: biz.name,
    founder: biz.founder,
    services: config.services,
    publicResources: config.publicResources,
    note: "Prices are not published on the website. Contact Patty for details.",
    inquiryForms: inquiryRouting(),
  };
}

function serviceAreasPayload() {
  return { business: biz.name, serviceAreas: config.serviceAreas, inquiryForms: inquiryRouting() };
}

function faqPayload(topic?: string) {
  let items = config.faq;
  const t = topic && topic.trim() ? topic.trim() : "";
  if (t) {
    const words = t.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
    const scored = items
      .map((f) => ({ f, score: words.filter((w) => (f.question + " " + f.answer).toLowerCase().includes(w)).length }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);
    if (scored.length) items = scored.map((x) => x.f);
  }
  return { business: biz.name, count: items.length, faq: items, filteredBy: t || null, inquiryForms: inquiryRouting() };
}

function overviewPayload() {
  return {
    business: biz,
    highlights: config.highlights,
    channels: {
      linkedin: config.channels.linkedin,
      substack: config.channels.substack,
      emailList: config.channels.emailList,
    },
    contact: { contactUrl: biz.contactUrl, inquiryForms: inquiryRouting(), phone: biz.phone },
    sources: config.sources,
    lastVerified: config.lastVerified,
  };
}

// ---------- MCP ----------

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const TOOLS = [
  {
    name: "get_services",
    title: "Get services",
    description:
      "Returns the services offered by Your Self-Health Coach™ and Patty Durell, including 12-week Self-Health Coaching and Mental Strength Training™, Self-Health Coach™ Workshops and Keynotes, and Positive Intelligence® Saboteur Assessment guidance, with summaries, scope and page links.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: READ_ONLY,
  },
  {
    name: "get_service_areas",
    title: "Get service areas",
    description:
      "Returns where Your Self-Health Coach™ offers coaching and speaking, including the Florida base near Tampa, availability across the United States, and virtual coaching and events.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: READ_ONLY,
  },
  {
    name: "get_business_faq",
    title: "Get business FAQ",
    description:
      "Returns verified frequently asked questions and answers about Patty Durell, Self-Health coaching, Mental Strength Training™, speaking, contacting Patty and her resources. Optionally filter with a topic keyword.",
    inputSchema: {
      type: "object",
      properties: { topic: { type: "string", description: "Optional keyword to filter FAQs, for example speaking, coaching or book." } },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
  {
    name: "get_business_overview_and_contact",
    title: "Get business overview and contact",
    description:
      "Returns an overview of Your Self-Health Coach™ and Patty Durell, including description, credentials, highlights, website, contact page, inquiry forms for speaking, coaching and general questions, and official channels.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: READ_ONLY,
  },
];

function rpcResult(id: unknown, result: unknown) {
  return { jsonrpc: "2.0", id: id ?? null, result };
}
function rpcError(id: unknown, code: number, message: string) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

function toolResult(payload: unknown) {
  return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }], structuredContent: payload, isError: false };
}

function callTool(name: string, args: Json) {
  switch (name) {
    case "get_services":
      return toolResult(servicesPayload());
    case "get_service_areas":
      return toolResult(serviceAreasPayload());
    case "get_business_faq":
      return toolResult(faqPayload(typeof args.topic === "string" ? args.topic : undefined));
    case "get_business_overview_and_contact":
      return toolResult(overviewPayload());
    default:
      return null;
  }
}

function handleRpc(msg: unknown): unknown | null {
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) return rpcError(null, -32600, "Invalid Request");
  const m = msg as Json;
  const id = m.id;
  const isNotification = !("id" in m) || id === undefined;
  if (m.jsonrpc !== "2.0" || typeof m.method !== "string") return isNotification ? null : rpcError(id, -32600, "Invalid Request");
  if (isNotification) return null;

  const method = m.method as string;
  const params = (m.params && typeof m.params === "object" ? m.params : {}) as Json;

  switch (method) {
    case "initialize": {
      const requested = typeof params.protocolVersion === "string" ? params.protocolVersion : LATEST_PROTOCOL;
      const protocolVersion = SUPPORTED_PROTOCOLS.includes(requested) ? requested : LATEST_PROTOCOL;
      return rpcResult(id, {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: SERVER_NAME, title: biz.name + " MCP Server", version: SERVER_VERSION },
        instructions:
          "Read-only information about " + biz.name + " and " + biz.founder + ". Use get_business_overview_and_contact, get_services, get_service_areas and get_business_faq for verified facts from " + biz.website,
      });
    }
    case "ping":
      return rpcResult(id, {});
    case "tools/list":
      return rpcResult(id, { tools: TOOLS });
    case "tools/call": {
      const name = typeof params.name === "string" ? params.name : "";
      const args = (params.arguments && typeof params.arguments === "object" ? params.arguments : {}) as Json;
      const result = callTool(name, args);
      if (!result) return rpcError(id, -32602, "Unknown tool: " + name);
      return rpcResult(id, result);
    }
    default:
      return rpcError(id, -32601, "Method not found: " + method);
  }
}

async function handleMcpPost(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(rpcError(null, -32700, "Parse error"), 400);
  }
  if (Array.isArray(body)) {
    if (body.length === 0) return json(rpcError(null, -32600, "Invalid Request"), 400);
    const responses = body.map(handleRpc).filter((r) => r !== null);
    if (responses.length === 0) return new Response(null, { status: 202 });
    return json(responses, 200, { "Cache-Control": "no-store" });
  }
  const res = handleRpc(body);
  if (res === null) return new Response(null, { status: 202 });
  return json(res, 200, { "Cache-Control": "no-store" });
}

// ---------- llms.txt ----------

function llmsTxt(base: string, full: boolean): string {
  const site = biz.website.replace(/\/$/, "");
  const L: string[] = [];
  L.push("# " + biz.name, "");
  L.push("> " + biz.shortDescription, "");
  L.push(biz.description, "");
  L.push("## Key facts", "");
  L.push("- Business: " + biz.name + ", founded by " + biz.founder);
  L.push("- Website: " + biz.website);
  L.push("- Contact page: " + biz.contactUrl);
  L.push("- Location: " + biz.location);
  L.push("- Service area: " + config.serviceAreas.summary);
  L.push("- Book: " + biz.book.title);
  L.push("- Framework: " + biz.framework.name + ", " + biz.framework.keys.map((k) => k.key).join(", ") + ", " + biz.framework.ribbon.toLowerCase());
  L.push("- LinkedIn: " + config.channels.linkedin);
  L.push("- Substack: " + config.channels.substack);
  L.push("", "## How to inquire", "");
  L.push("Inquiries go through the website forms below.", "");
  L.push("- Speaking, keynotes and workshops: [Book Patty](" + forms.speaking + ")");
  L.push("- Executive coaching and Mental Strength Training™: [Mental Strength Training](" + forms.coaching + ")");
  L.push("- General inquiries, media and contact: [Contact](" + forms.general + ")");
  L.push("", "## Services", "");
  for (const s of config.services) L.push("- [" + s.name + "](" + s.url + "): " + s.summary + (full ? " " + s.scope : ""));
  L.push("", "## Public resources", "");
  for (const r of config.publicResources) L.push("- [" + r.name + "](" + r.url + "): " + r.note);
  L.push("", "## Pages", "");
  L.push("- [Home](" + site + "/home/): Overview of Patty's coaching, speaking and resources");
  L.push("- [About Patty Durell](" + biz.aboutUrl + "): Background, credentials and the meaning of Self-Health");
  L.push("- [Speaking](" + biz.speakingUrl + "): Speaking topics, formats and speaking FAQs");
  L.push("- [Contact](" + biz.contactUrl + "): Contact form for coaching, speaking, media and resource questions");
  L.push("- [Privacy Policy](" + biz.privacyPolicyUrl + ")");
  L.push("", "## Machine-readable endpoints", "");
  L.push("- [MCP endpoint](" + base + "/mcp): Streamable HTTP, JSON-RPC 2.0");
  L.push("- [MCP server card](" + base + "/.well-known/mcp/server-card.json)");
  L.push("- [OpenAPI specification](" + base + "/openapi.json)");
  L.push("- [Services API](" + base + "/api/services)");
  L.push("- [Service areas API](" + base + "/api/service-areas)");
  L.push("- [FAQ API](" + base + "/api/faq)");
  L.push("- [Overview API](" + base + "/api/overview)");
  L.push("- [Full llms.txt](" + base + "/llms-full.txt)");
  if (full) {
    L.push("", "## About " + biz.founder, "");
    L.push(biz.founderCredentials + ".", "");
    L.push(biz.selfHealthDefinition, "");
    L.push(biz.boundaries, "");
    L.push("## The 4 Keys", "");
    for (const k of biz.framework.keys) L.push("- " + k.key + " (" + k.outcome + "): " + k.summary);
    L.push("", "## Highlights and credentials", "");
    for (const h of config.highlights) L.push("- " + h.text + (h.date ? " (" + h.date + ")" : "") + ". Source: " + h.source);
    L.push("", "## Trademarks", "");
    L.push("- Patty Durell: " + biz.trademarks.pattyDurell.join(", "));
    L.push("- Third-party marks credited: " + biz.trademarks.thirdParty.join(", "));
    L.push("", "## Service areas", "");
    L.push(config.serviceAreas.summary, "");
    L.push("- Coaching: " + config.serviceAreas.coaching);
    L.push("- Speaking: " + config.serviceAreas.speaking);
    L.push("", "## Frequently asked questions");
    for (const f of config.faq) L.push("", "### " + f.question, "", f.answer, "", "Source: " + f.source);
  }
  L.push("", "Last verified: " + config.lastVerified + ".", "");
  return L.join("\n");
}

// ---------- OpenAPI ----------

function openapi(base: string) {
  const ok = (desc: string) => ({ "200": { description: desc, content: { "application/json": { schema: { type: "object" } } } } });
  return {
    openapi: "3.1.0",
    info: {
      title: biz.name + " Public Data API",
      version: SERVER_VERSION,
      description:
        "Read-only public data feed for " + biz.name + " and " + biz.founder + ", covering services, service areas, frequently asked questions, and business overview and contact details. Inquiries go through the website forms: speaking, keynotes and workshops at " + forms.speaking + ", executive coaching and Mental Strength Training™ at " + forms.coaching + ", and general inquiries, media and contact at " + forms.general + ".",
      contact: { name: biz.name, url: biz.contactUrl },
    },
    servers: [{ url: base }],
    paths: {
      "/api/services": { get: { operationId: "getServices", summary: "List services and public resources", responses: ok("Services") } },
      "/api/service-areas": { get: { operationId: "getServiceAreas", summary: "Get service areas", responses: ok("Service areas") } },
      "/api/faq": {
        get: {
          operationId: "getFaq",
          summary: "Get frequently asked questions",
          parameters: [{ name: "topic", in: "query", required: false, schema: { type: "string" }, description: "Optional keyword filter" }],
          responses: ok("FAQ entries"),
        },
      },
      "/api/overview": { get: { operationId: "getOverview", summary: "Get business overview and contact details", responses: ok("Overview") } },
      "/llms.txt": { get: { operationId: "getLlmsTxt", summary: "Get llms.txt", responses: { "200": { description: "llms.txt", content: { "text/plain": { schema: { type: "string" } } } } } } },
      "/mcp": { post: { operationId: "mcpEndpoint", summary: "MCP Streamable HTTP JSON-RPC endpoint", responses: { "200": { description: "JSON-RPC response" } } } },
    },
  };
}

// ---------- HTML (Patty Durell Brand Guidelines: Stage dark header/footer + Paper light body) ----------

function landing(base: string): string {
  const c = config.brand.colors;
  const services = config.services
    .map((s) => '<li><a href="' + esc(s.url) + '"><strong>' + esc(s.name) + "</strong></a><br>" + esc(s.summary) + "</li>")
    .join("\n");
  const tools = TOOLS.map((t) => "<li><code>" + esc(t.name) + "</code>, " + esc(t.description) + "</li>").join("\n");
  const banner = isPlaceholderUrl()
    ? '<p class="banner">Preview mode. The public Worker URL is set when deployed, so links below use the current host.</p>'
    : "";
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    "<title>" + esc(biz.name) + " | MCP Server and Public Data Feed</title>",
    '<link rel="preconnect" href="https://fonts.googleapis.com">',
    '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
    '<link href="https://fonts.googleapis.com/css2?family=Bodoni+Moda:wght@500&family=Fraunces:opsz,wght@9..144,400;9..144,500&family=Montserrat:wght@500;600&family=Source+Sans+3:wght@400;600&display=swap" rel="stylesheet">',
    "<style>",
    ":root{--midnight:" + c.midnight + ";--plum:" + c.plum + ";--royal:" + c.royal + ";--gold:" + c.gold + ";--pearl:" + c.pearl + ";--lilac:" + c.lilac + ";--font-name:'Bodoni Moda',Georgia,serif;--font-display:'Fraunces',Georgia,serif;--font-sans:'Montserrat',Arial,sans-serif;--font-body:'Source Sans 3',Arial,sans-serif;}",
    "*{box-sizing:border-box}",
    "body{margin:0;font-family:var(--font-body);font-size:17px;color:var(--midnight);background:var(--pearl);line-height:1.65}",
    "header{background:var(--midnight);color:var(--pearl);padding:56px 22px;border-bottom:3px solid var(--gold)}",
    ".wrap{max-width:960px;margin:0 auto}",
    ".eyebrow{font-family:var(--font-sans);color:var(--gold);text-transform:uppercase;letter-spacing:.26em;font-weight:600;font-size:.8rem;margin:0 0 12px}",
    ".person{font-family:var(--font-name);font-weight:500;font-size:clamp(2.2rem,4.8vw,3.4rem);line-height:1.08;margin:0;color:var(--pearl)}",
    ".subtitle{font-family:var(--font-display);font-weight:400;font-size:clamp(1.2rem,2.4vw,1.6rem);color:var(--lilac);margin:10px 0 14px}",
    "header p.lead{max-width:720px;color:var(--pearl);margin:0}",
    "main{padding:44px 22px}",
    "section{margin:0 0 36px}",
    "h2{font-family:var(--font-display);font-weight:500;color:var(--royal);font-size:1.6rem;margin:0 0 12px}",
    ".card{background:#ffffff;border:1px solid rgba(90,48,144,.18);border-radius:16px;padding:24px 28px;margin-bottom:20px}",
    ".stage-card{background:var(--plum);color:var(--pearl);border:1px solid var(--gold);border-radius:16px;padding:24px 28px;margin-bottom:20px}",
    ".stage-card h2{color:var(--pearl)}",
    ".stage-card .eyebrow{margin-bottom:8px}",
    ".stage-card a{color:var(--lilac)}",
    ".stage-card code{background:var(--midnight);color:var(--gold);padding:2px 7px;border-radius:6px}",
    "a{color:var(--royal)}",
    "code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.92em;background:rgba(90,48,144,.1);color:var(--midnight);padding:2px 6px;border-radius:6px}",
    "pre{background:var(--midnight);color:var(--pearl);padding:16px;border-radius:12px;overflow:auto;border:1px solid rgba(201,174,85,.45)}",
    ".banner{background:var(--plum);color:var(--pearl);border-left:4px solid var(--gold);padding:12px 16px;border-radius:10px;font-family:var(--font-sans);font-size:.9rem}",
    "ul{padding-left:20px}",
    "li{margin-bottom:10px}",
    "footer{background:var(--midnight);color:var(--lilac);padding:28px 22px;font-family:var(--font-sans);font-size:.82rem;letter-spacing:.04em;border-top:2px solid var(--gold)}",
    "footer a{color:var(--pearl)}",
    "</style>",
    "</head>",
    "<body>",
    '<header><div class="wrap">',
    '<p class="eyebrow">' + esc(biz.name) + "</p>",
    '<h1 class="person">' + esc(biz.founder) + "</h1>",
    '<p class="subtitle">MCP Server and Public Data Feed</p>',
    '<p class="lead">' + esc(biz.shortDescription) + "</p>",
    "</div></header>",
    '<main><div class="wrap">',
    banner,
    '<section class="card">',
    "<h2>About</h2>",
    "<p>" + esc(biz.description) + "</p>",
    "<p>Location: " + esc(biz.location) + ". Service area: " + esc(config.serviceAreas.summary) + "</p>",
    '<p>Website: <a href="' + esc(biz.website) + '">' + esc(biz.website) + "</a><br>",
    'Contact: <a href="' + esc(biz.contactUrl) + '">' + esc(biz.contactUrl) + "</a></p>",
    "<p>Inquiries go through the website forms.</p>",
    "<ul>",
    '<li>Speaking, keynotes and workshops: <a href="' + esc(forms.speaking) + '">' + esc(forms.speaking) + "</a></li>",
    '<li>Executive coaching and Mental Strength Training™: <a href="' + esc(forms.coaching) + '">' + esc(forms.coaching) + "</a></li>",
    '<li>General inquiries, media and contact: <a href="' + esc(forms.general) + '">' + esc(forms.general) + "</a></li>",
    "</ul>",
    "</section>",
    '<section class="card">',
    "<h2>Services</h2>",
    "<ul>" + services + "</ul>",
    "</section>",
    '<section class="stage-card">',
    '<p class="eyebrow">Streamable HTTP</p>',
    "<h2>MCP endpoint</h2>",
    "<p>Connect an MCP client that supports Streamable HTTP to <code>" + esc(base) + "/mcp</code>. The server is read-only and offers four tools.</p>",
    "<ul>" + tools + "</ul>",
    "<pre>curl -X POST " + esc(base) + "/mcp \\\n  -H \"Content-Type: application/json\" \\\n  -H \"Accept: application/json, text/event-stream\" \\\n  -d '{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/list\"}'</pre>",
    "</section>",
    '<section class="card">',
    "<h2>Public endpoints</h2>",
    "<ul>",
    '<li><a href="/mcp">/mcp</a>, MCP Streamable HTTP endpoint for POST and OPTIONS</li>',
    '<li><a href="/health">/health</a>, health check</li>',
    '<li><a href="/.well-known/mcp/server-card.json">/.well-known/mcp/server-card.json</a>, MCP server card</li>',
    '<li><a href="/llms.txt">/llms.txt</a> and <a href="/llms-full.txt">/llms-full.txt</a>, summaries for AI assistants</li>',
    '<li><a href="/openapi.json">/openapi.json</a>, OpenAPI 3.1 specification</li>',
    '<li><a href="/api/services">/api/services</a>, <a href="/api/service-areas">/api/service-areas</a>, <a href="/api/faq">/api/faq</a>, <a href="/api/overview">/api/overview</a></li>',
    '<li><a href="/privacy">/privacy</a>, privacy information for this server</li>',
    "</ul>",
    "</section>",
    "</div></main>",
    '<footer><div class="wrap">',
    esc(biz.name) + ' | <a href="' + esc(biz.website) + '">' + esc(biz.website) + '</a> | <a href="' + esc(biz.privacyPolicyUrl) + '">Privacy Policy</a>',
    "</div></footer>",
    "</body>",
    "</html>",
  ].join("\n");
}

function privacyPage(): string {
  const c = config.brand.colors;
  return [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    "<title>Privacy | " + esc(biz.name) + " MCP Server</title>",
    '<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500&family=Source+Sans+3:wght@400;600&display=swap" rel="stylesheet">',
    "<style>body{margin:0;font-family:'Source Sans 3',Arial,sans-serif;color:" + c.midnight + ";background:" + c.pearl + ";line-height:1.65}header{background:" + c.midnight + ";color:" + c.pearl + ";padding:36px 22px;border-bottom:3px solid " + c.gold + "}h1,h2{font-family:'Fraunces',Georgia,serif;font-weight:500}h2{color:" + c.royal + "}main{max-width:820px;margin:0 auto;padding:32px 22px}a{color:" + c.royal + "}</style>",
    "</head><body>",
    "<header><h1>Privacy information for the " + esc(biz.name) + " MCP server</h1></header>",
    "<main>",
    "<p>This server publishes public business information about " + esc(biz.name) + " and " + esc(biz.founder) + ". It is read-only, and it does not offer forms, accounts or bookings.</p>",
    "<h2>Information handled</h2>",
    "<p>The server does not ask for or store personal information. Like most web hosting, the hosting provider may process standard technical request data, such as IP address and request time, to deliver and protect the service.</p>",
    "<h2>Business privacy policy</h2>",
    "<p>For how " + esc(biz.founder) + ' handles personal information on her website and in her services, please read the <a href="' + esc(biz.privacyPolicyUrl) + '">privacy policy on ' + esc(biz.website) + "</a>.</p>",
    "<h2>Contact</h2>",
    '<p>Questions can be sent through the contact form at <a href="' + esc(biz.contactUrl) + '">' + esc(biz.contactUrl) + '</a>. Speaking, keynote and workshop requests go through <a href="' + esc(forms.speaking) + '">' + esc(forms.speaking) + '</a>, and executive coaching and Mental Strength Training™ inquiries go through <a href="' + esc(forms.coaching) + '">' + esc(forms.coaching) + "</a>.</p>",
    '<p><a href="/">Back to the server overview</a></p>',
    "</main></body></html>",
  ].join("\n");
}

function serverCard(base: string) {
  return {
    serverInfo: { name: SERVER_NAME, title: biz.name + " MCP Server", version: SERVER_VERSION },
    description:
      "Read-only MCP server with verified public information about " + biz.name + " and " + biz.founder + ", including services, service areas, FAQs, and overview and contact details.",
    url: base + "/mcp",
    transport: { type: "streamable-http", endpoint: "/mcp" },
    protocolVersions: SUPPORTED_PROTOCOLS,
    capabilities: { tools: { listChanged: false } },
    authentication: { required: false },
    tools: TOOLS.map((t) => ({ name: t.name, description: t.description })),
    documentation: { llmsTxt: base + "/llms.txt", openapi: base + "/openapi.json", website: biz.website },
    provider: { name: biz.name, url: biz.website },
    inquiryForms: inquiryRouting(),
  };
}

// ---------- Router ----------

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const base = baseUrl(request);
    const method = request.method.toUpperCase();

    if (method === "OPTIONS") return withCors(new Response(null, { status: 204 }));

    let res: Response;
    if (path === "/mcp") {
      if (method === "POST") res = await handleMcpPost(request);
      else if (method === "GET")
        res = json({ error: "This MCP endpoint accepts POST requests with JSON-RPC 2.0 messages.", endpoint: base + "/mcp" }, 405, { Allow: "POST, OPTIONS" });
      else res = json({ error: "Method not allowed" }, 405, { Allow: "POST, OPTIONS" });
    } else if (method !== "GET" && method !== "HEAD") {
      res = json({ error: "Method not allowed" }, 405, { Allow: "GET, HEAD, OPTIONS" });
    } else {
      switch (path) {
        case "/":
          res = text(landing(base), "text/html; charset=utf-8");
          break;
        case "/health":
          res = json({ status: "ok", server: SERVER_NAME, version: SERVER_VERSION, business: biz.name, inquiryForms: inquiryRouting() });
          break;
        case "/.well-known/mcp/server-card.json":
        case "/.well-known/mcp.json":
          res = json(serverCard(base));
          break;
        case "/llms.txt":
          res = text(llmsTxt(base, false));
          break;
        case "/llms-full.txt":
          res = text(llmsTxt(base, true));
          break;
        case "/openapi.json":
          res = json(openapi(base));
          break;
        case "/privacy":
          res = text(privacyPage(), "text/html; charset=utf-8");
          break;
        case "/api/services":
          res = json(servicesPayload());
          break;
        case "/api/service-areas":
          res = json(serviceAreasPayload());
          break;
        case "/api/faq":
          res = json(faqPayload(url.searchParams.get("topic") ?? undefined));
          break;
        case "/api/overview":
          res = json(overviewPayload());
          break;
        case "/robots.txt":
          res = text("User-agent: *\nAllow: /\n");
          break;
        default:
          res = json({ error: "Not found", path }, 404);
      }
      if (method === "HEAD") res = new Response(null, { status: res.status, headers: res.headers });
    }
    if (res.body !== null && method !== "HEAD") {
      const type = res.headers.get("Content-Type") || "";
      const body = trackSiteLinks(await res.text(), type.startsWith("text/html"));
      res = new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
    }
    return withCors(res);
  },
};
