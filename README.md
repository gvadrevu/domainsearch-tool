# Poojitha Technologies AI Tools

A collection of free, open-source AI tools built by **Poojitha Technologies** for **Antigravity, ChatGPT, Claude, Cursor, Windsurf**, and other MCP/OpenAPI-compatible AI assistants.

---

## Available Tools

### 1. Domain Search Tool (`domain-search-tool`)
Check real-time domain name availability using **RDAP** (`rdap.org`) and **Cloudflare DNS-over-HTTPS**—no paid registrar APIs required.

- **Live Base URL:** `https://domain-search-tool.pt-ai-tools.workers.dev`
- **MCP Endpoint:** `https://domain-search-tool.pt-ai-tools.workers.dev/mcp`
- **OpenAPI Schema (ChatGPT):** `https://domain-search-tool.pt-ai-tools.workers.dev/openapi.json`
- **REST Endpoints:**
  - `GET /check?domain=example.com` — Check a single domain
  - `POST /check` — Check a single domain (`{ "domain": "example.com" }`) or batch up to 10 domains (`{ "domains": ["app.com", "app.io"] }`)

---

## How to Use

### Antigravity / Claude / Cursor / Windsurf (MCP)
Add the following to your `mcp_config.json` (in Antigravity: `~/.gemini/config/mcp_config.json`):

```json
{
  "mcpServers": {
    "domain-search": {
      "url": "https://domain-search-tool.pt-ai-tools.workers.dev/mcp"
    }
  }
}
```

### ChatGPT (Custom GPT Actions)
1. Go to **Explore GPTs → Create**.
2. Open **Configure → Actions → Create new action**.
3. Click **Import from URL** and enter:
   ```
   https://domain-search-tool.pt-ai-tools.workers.dev/openapi.json
   ```
4. Save and publish your Custom GPT.

---

## Self-Hosting (Free on Cloudflare Workers)

```bash
npm install
npm run dev        # Test locally at http://localhost:8787
npx wrangler login # Log in to your free Cloudflare account
npm run deploy     # Deploy to Cloudflare Workers
```

---

## License
Open-source and free to use.
