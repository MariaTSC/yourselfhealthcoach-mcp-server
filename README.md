# Your Self-Health Coach™ MCP Server, llms.txt and OpenAPI Feed

A zero-dependency Cloudflare Worker that publishes verified public information about Your Self-Health Coach™ and Patty Durell as a remote MCP server, llms.txt files and a read-only OpenAPI data feed.

Live Worker URL: https://yourselfhealthcoach-mcp-server.thescalingcompany.workers.dev

## Endpoints

| Route | Purpose |
| --- | --- |
| POST /mcp | MCP Streamable HTTP, JSON-RPC 2.0 (protocols 2025-03-26 and 2024-11-05) |
| OPTIONS /mcp | CORS preflight |
| GET / | Branded landing and documentation page using Patty Durell's Brand Guidelines |
| GET /health | Health check |
| GET /.well-known/mcp/server-card.json | MCP server card |
| GET /llms.txt | Short summary for AI assistants |
| GET /llms-full.txt | Full summary with highlights, trademarks, service areas and FAQs |
| GET /openapi.json | OpenAPI 3.1 specification |
| GET /privacy | Privacy information for this server |
| GET /api/services | Services and public resources |
| GET /api/service-areas | Service areas |
| GET /api/faq?topic= | Frequently asked questions, with optional keyword filter |
| GET /api/overview | Business overview and contact details |

## MCP tools (all read-only)

1. get_services
2. get_service_areas
3. get_business_faq (optional "topic" argument)
4. get_business_overview_and_contact

## Connect from an MCP client

Use the Streamable HTTP endpoint:

    https://yourselfhealthcoach-mcp-server.thescalingcompany.workers.dev/mcp

Example curl request:

    curl -X POST https://yourselfhealthcoach-mcp-server.thescalingcompany.workers.dev/mcp \
      -H "Content-Type: application/json" \
      -H "Accept: application/json, text/event-stream" \
      -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'

## Content source

Every fact is read from src/business-config.json, compiled from https://yourselfhealthcoach.com/ and Patty Durell's approved November 2026 Brand Guidelines.

## Local development and tests

    npm install
    npm run typecheck
    npm run smoke
    npm run deploy:dry-run
    npm run dev
