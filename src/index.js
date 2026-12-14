/**
 * Domain Search Tool - Cloudflare Worker
 * Exposes:
 *   - GET  /check?domain=example.com   (REST endpoint for single domain)
 *   - POST /check                      (REST endpoint for { domain } or { domains: [] })
 *   - GET  /openapi.json               (OpenAPI 3.1.0 schema for ChatGPT Custom GPTs)
 *   - POST /mcp                        (JSON-RPC 2.0 MCP endpoint for Antigravity, Claude, Cursor, etc.)
 */

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Mcp-Session-Id",
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...CORS_HEADERS,
    },
  });
}

function normalizeDomain(input) {
  if (!input || typeof input !== "string") return null;
  let domain = input.trim().toLowerCase();
  domain = domain.replace(/^https?:\/\//, "").split("/")[0].split("?")[0];
  // Basic domain validation
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain)) {
    return null;
  }
  return domain;
}

async function checkDns(domain) {
  try {
    const res = await fetch(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=NS`,
      { headers: { Accept: "application/dns-json" } }
    );
    if (!res.ok) return null;
    const data = await res.json();
    // Status 0 (NOERROR) with Answer means DNS records exist; Status 3 (NXDOMAIN) means no DNS
    return {
      status: data.Status,
      hasRecords: Array.isArray(data.Answer) && data.Answer.length > 0,
    };
  } catch {
    return null;
  }
}

async function checkDomainAvailability(rawDomain) {
  const domain = normalizeDomain(rawDomain);
  if (!domain) {
    return {
      domain: rawDomain,
      valid: false,
      available: null,
      error: "Invalid domain format. Example: example.com",
    };
  }

  try {
    const rdapRes = await fetch(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
      headers: {
        Accept: "application/rdap+json, application/json",
        "User-Agent": "domain-search-tool/1.0",
      },
    });

    if (rdapRes.status === 404) {
      const dns = await checkDns(domain);
      return {
        domain,
        valid: true,
        available: dns?.hasRecords ? false : true,
        confidence: dns?.hasRecords ? "low (404 RDAP but DNS exists)" : "high",
        source: "rdap.org + cloudflare-dns",
      };
    }

    if (rdapRes.ok) {
      const rdap = await rdapRes.json();
      const events = Array.isArray(rdap.events) ? rdap.events : [];
      const expiration = events.find((e) => e.eventAction === "expiration")?.eventDate || null;
      const registration = events.find((e) => e.eventAction === "registration")?.eventDate || null;

      return {
        domain,
        valid: true,
        available: false,
        status: rdap.status || [],
        registeredAt: registration,
        expiresAt: expiration,
        source: "rdap.org",
      };
    }

    // Fallback to DNS if RDAP rate-limits or doesn't support the TLD
    const dns = await checkDns(domain);
    return {
      domain,
      valid: true,
      available: dns ? !dns.hasRecords : null,
      confidence: "medium (RDAP unavailable, DNS fallback)",
      rdapStatus: rdapRes.status,
      source: "cloudflare-dns",
    };
  } catch (err) {
    return {
      domain,
      valid: true,
      available: null,
      error: err.message || "Lookup failed",
    };
  }
}

function getOpenApiSpec(origin) {
  return {
    openapi: "3.1.0",
    info: {
      title: "Domain Availability Search API",
      description: "Check whether domain names are available for registration using RDAP and DNS.",
      version: "1.0.0",
    },
    servers: [{ url: origin }],
    paths: {
      "/check": {
        get: {
          operationId: "checkDomain",
          summary: "Check availability of a single domain",
          parameters: [
            {
              name: "domain",
              in: "query",
              required: true,
              schema: { type: "string" },
              description: "The domain name to check (e.g. example.com)",
            },
          ],
          responses: {
            200: {
              description: "Domain availability result",
              content: {
                "application/json": {
                  schema: { type: "object" },
                },
              },
            },
          },
        },
        post: {
          operationId: "checkDomains",
          summary: "Check availability of one or more domains",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    domains: {
                      type: "array",
                      items: { type: "string" },
                      description: "List of domain names to check (max 10)",
                    },
                  },
                  required: ["domains"],
                },
              },
            },
          },
          responses: {
            200: {
              description: "List of domain availability results",
              content: {
                "application/json": {
                  schema: { type: "object" },
                },
              },
            },
          },
        },
      },
    },
  };
}

const MCP_TOOLS = [
  {
    name: "check_domain",
    description: "Check if a domain name is available for registration using RDAP and DNS.",
    inputSchema: {
      type: "object",
      properties: {
        domain: {
          type: "string",
          description: "Domain name to check (e.g. mycoolapp.com)",
        },
      },
      required: ["domain"],
    },
  },
  {
    name: "check_domains",
    description: "Check availability for multiple domain names at once (up to 10).",
    inputSchema: {
      type: "object",
      properties: {
        domains: {
          type: "array",
          items: { type: "string" },
          description: "List of domain names to check (e.g. ['app.com', 'app.io'])",
        },
      },
      required: ["domains"],
    },
  },
];

async function handleMcpRequest(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
  }

  const { id, method, params } = body;

  if (method === "initialize") {
    return jsonResponse({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "domain-search-tool", version: "1.0.0" },
      },
    });
  }

  if (method === "notifications/initialized") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (method === "tools/list") {
    return jsonResponse({
      jsonrpc: "2.0",
      id,
      result: { tools: MCP_TOOLS },
    });
  }

  if (method === "tools/call") {
    const toolName = params?.name;
    const args = params?.arguments || {};

    if (toolName === "check_domain") {
      const result = await checkDomainAvailability(args.domain);
      return jsonResponse({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        },
      });
    }

    if (toolName === "check_domains") {
      const list = Array.isArray(args.domains) ? args.domains.slice(0, 10) : [];
      const results = await Promise.all(list.map(checkDomainAvailability));
      return jsonResponse({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(results, null, 2) }],
        },
      });
    }

    return jsonResponse({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Unknown tool: ${toolName}` },
    });
  }

  return jsonResponse({
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  });
}

export default {
  async fetch(request) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);

    if (url.pathname === "/openapi.json" && request.method === "GET") {
      return jsonResponse(getOpenApiSpec(url.origin));
    }

    if (url.pathname === "/check" && request.method === "GET") {
      const domain = url.searchParams.get("domain");
      if (!domain) {
        return jsonResponse({ error: "Missing ?domain= query parameter" }, 400);
      }
      const result = await checkDomainAvailability(domain);
      return jsonResponse(result);
    }

    if (url.pathname === "/check" && request.method === "POST") {
      try {
        const body = await request.json();
        if (Array.isArray(body.domains)) {
          const results = await Promise.all(body.domains.slice(0, 10).map(checkDomainAvailability));
          return jsonResponse({ results });
        }
        if (body.domain) {
          const result = await checkDomainAvailability(body.domain);
          return jsonResponse(result);
        }
        return jsonResponse({ error: "Provide 'domain' or 'domains' in JSON body" }, 400);
      } catch {
        return jsonResponse({ error: "Invalid JSON body" }, 400);
      }
    }

    if (url.pathname === "/mcp" && request.method === "POST") {
      return handleMcpRequest(request);
    }

    return jsonResponse({
      name: "domain-search-tool",
      endpoints: {
        rest_single: "GET /check?domain=example.com",
        rest_batch: "POST /check",
        openapi: "GET /openapi.json",
        mcp: "POST /mcp",
      },
    });
  },
};
