var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// .wrangler/tmp/bundle-lUtewZ/strip-cf-connecting-ip-header.js
function stripCfConnectingIPHeader(input, init) {
  const request = new Request(input, init);
  request.headers.delete("CF-Connecting-IP");
  return request;
}
__name(stripCfConnectingIPHeader, "stripCfConnectingIPHeader");
globalThis.fetch = new Proxy(globalThis.fetch, {
  apply(target, thisArg, argArray) {
    return Reflect.apply(target, thisArg, [
      stripCfConnectingIPHeader.apply(null, argArray)
    ]);
  }
});

// src/index.js
var CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Mcp-Session-Id"
};
function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...CORS_HEADERS
    }
  });
}
__name(jsonResponse, "jsonResponse");
function normalizeDomain(input) {
  if (!input || typeof input !== "string")
    return null;
  let domain = input.trim().toLowerCase();
  domain = domain.replace(/^https?:\/\//, "").split("/")[0].split("?")[0];
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain)) {
    return null;
  }
  return domain;
}
__name(normalizeDomain, "normalizeDomain");
async function checkDns(domain) {
  try {
    const res = await fetch(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=NS`,
      { headers: { Accept: "application/dns-json" } }
    );
    if (!res.ok)
      return null;
    const data = await res.json();
    return {
      status: data.Status,
      hasRecords: Array.isArray(data.Answer) && data.Answer.length > 0
    };
  } catch {
    return null;
  }
}
__name(checkDns, "checkDns");
async function checkDomainAvailability(rawDomain) {
  const domain = normalizeDomain(rawDomain);
  if (!domain) {
    return {
      domain: rawDomain,
      valid: false,
      available: null,
      error: "Invalid domain format. Example: example.com"
    };
  }
  try {
    const rdapRes = await fetch(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
      headers: {
        Accept: "application/rdap+json, application/json",
        "User-Agent": "domain-search-tool/1.0"
      }
    });
    if (rdapRes.status === 404) {
      const dns2 = await checkDns(domain);
      return {
        domain,
        valid: true,
        available: dns2?.hasRecords ? false : true,
        confidence: dns2?.hasRecords ? "low (404 RDAP but DNS exists)" : "high",
        source: "rdap.org + cloudflare-dns"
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
        source: "rdap.org"
      };
    }
    const dns = await checkDns(domain);
    return {
      domain,
      valid: true,
      available: dns ? !dns.hasRecords : null,
      confidence: "medium (RDAP unavailable, DNS fallback)",
      rdapStatus: rdapRes.status,
      source: "cloudflare-dns"
    };
  } catch (err) {
    return {
      domain,
      valid: true,
      available: null,
      error: err.message || "Lookup failed"
    };
  }
}
__name(checkDomainAvailability, "checkDomainAvailability");
function getOpenApiSpec(origin) {
  return {
    openapi: "3.1.0",
    info: {
      title: "Domain Availability Search API",
      description: "Check whether domain names are available for registration using RDAP and DNS.",
      version: "1.0.0"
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
              description: "The domain name to check (e.g. example.com)"
            }
          ],
          responses: {
            200: {
              description: "Domain availability result",
              content: {
                "application/json": {
                  schema: { type: "object" }
                }
              }
            }
          }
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
                      description: "List of domain names to check (max 10)"
                    }
                  },
                  required: ["domains"]
                }
              }
            }
          },
          responses: {
            200: {
              description: "List of domain availability results",
              content: {
                "application/json": {
                  schema: { type: "object" }
                }
              }
            }
          }
        }
      }
    }
  };
}
__name(getOpenApiSpec, "getOpenApiSpec");
var MCP_TOOLS = [
  {
    name: "check_domain",
    description: "Check if a domain name is available for registration using RDAP and DNS.",
    inputSchema: {
      type: "object",
      properties: {
        domain: {
          type: "string",
          description: "Domain name to check (e.g. mycoolapp.com)"
        }
      },
      required: ["domain"]
    }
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
          description: "List of domain names to check (e.g. ['app.com', 'app.io'])"
        }
      },
      required: ["domains"]
    }
  }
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
        serverInfo: { name: "domain-search-tool", version: "1.0.0" }
      }
    });
  }
  if (method === "notifications/initialized") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (method === "tools/list") {
    return jsonResponse({
      jsonrpc: "2.0",
      id,
      result: { tools: MCP_TOOLS }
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
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }]
        }
      });
    }
    if (toolName === "check_domains") {
      const list = Array.isArray(args.domains) ? args.domains.slice(0, 10) : [];
      const results = await Promise.all(list.map(checkDomainAvailability));
      return jsonResponse({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(results, null, 2) }]
        }
      });
    }
    return jsonResponse({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Unknown tool: ${toolName}` }
    });
  }
  return jsonResponse({
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${method}` }
  });
}
__name(handleMcpRequest, "handleMcpRequest");
var src_default = {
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
        mcp: "POST /mcp"
      }
    });
  }
};

// node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    return Response.json(error, {
      status: 500,
      headers: { "MF-Experimental-Error-Stack": "true" }
    });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-lUtewZ/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = src_default;

// node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-lUtewZ/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof __Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
__name(__Facade_ScheduledController__, "__Facade_ScheduledController__");
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = (request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    };
    #dispatcher = (type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    };
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=index.js.map
