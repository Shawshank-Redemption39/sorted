// The smallest client for Zepto's connection (an MCP server over "streamable HTTP"):
// say hello, list what it can do, and call one thing at a time. Answers come back as JSON,
// or as a short event stream that carries the same JSON.

type Fetch = typeof fetch;

export interface McpTool {
  name: string;
  description?: string;
  inputSchema?: { properties?: Record<string, { type?: string; enum?: unknown[]; items?: unknown; properties?: Record<string, unknown> }>; required?: string[] };
}

export class McpError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "McpError";
  }
}

export class McpSession {
  private id = 0;
  private session: string | null = null;
  private starting: Promise<void> | null = null;
  private toolList: McpTool[] | null = null;

  constructor(private readonly url: string, private readonly accessToken: string, private readonly f: Fetch = fetch) {}

  private async post(body: Record<string, unknown>, expectAnswer: boolean): Promise<any> {
    const headers: Record<string, string> = {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${this.accessToken}`,
      "mcp-protocol-version": "2025-06-18",
    };
    if (this.session) headers["mcp-session-id"] = this.session;
    const r = await this.f(this.url, { method: "POST", headers, body: JSON.stringify(body) });
    const sid = r.headers.get("mcp-session-id");
    if (sid) this.session = sid;
    if (r.status === 401 || r.status === 403) throw new McpError("Zepto did not accept the sign-in", r.status);
    if (!r.ok) throw new McpError(`Zepto answered with an error (HTTP ${r.status})`, r.status);
    if (!expectAnswer) return null;
    const text = await r.text();
    let msg: any = null;
    if ((r.headers.get("content-type") ?? "").includes("text/event-stream")) {
      for (const block of text.split(/\r?\n\r?\n/)) {
        const data = block.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n");
        if (!data) continue;
        try {
          const j = JSON.parse(data);
          if (j && j.id === body.id) msg = j;
        } catch {
          /* not ours */
        }
      }
    } else {
      try {
        msg = JSON.parse(text);
      } catch {
        /* handled below */
      }
    }
    if (!msg) throw new McpError("Zepto sent an answer Sorted could not read");
    if (msg.error) throw new McpError(String(msg.error.message ?? "Zepto refused that"));
    return msg.result;
  }

  /** Say hello once, however many questions arrive together while the conversation opens. */
  private start(): Promise<void> {
    if (!this.starting) {
      const hello = this.hello();
      this.starting = hello;
      hello.catch(() => {
        if (this.starting === hello) this.starting = null; // the next question tries again
      });
    }
    return this.starting;
  }

  private async hello(): Promise<void> {
    await this.post({ jsonrpc: "2.0", id: ++this.id, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "Sorted", version: "1.0" } } }, true);
    await this.post({ jsonrpc: "2.0", method: "notifications/initialized" }, false);
  }

  /** Which conversation is open now. */
  get current(): string | null {
    return this.session;
  }

  /** Zepto has dropped this conversation: the next question opens a new one. */
  forget(): void {
    this.session = null;
    this.starting = null;
  }

  async tools(): Promise<McpTool[]> {
    if (this.toolList) return this.toolList;
    await this.start();
    const res = await this.post({ jsonrpc: "2.0", id: ++this.id, method: "tools/list", params: {} }, true);
    this.toolList = (res?.tools ?? []) as McpTool[];
    return this.toolList;
  }

  /** Call one tool. `data`: its structured answer, or its text read as JSON, if either is there. `text`: what it said in words. */
  async call(name: string, args: Record<string, unknown>): Promise<{ data: unknown; text: string }> {
    await this.start();
    const res = await this.post({ jsonrpc: "2.0", id: ++this.id, method: "tools/call", params: { name, arguments: args } }, true);
    const text: string = (res?.content ?? []).filter((c: any) => c?.type === "text" && typeof c.text === "string").map((c: any) => c.text).join("\n");
    if (res?.isError) throw new McpError(text.slice(0, 300) || "Zepto refused that");
    let data: unknown = res?.structuredContent;
    if (data === undefined) {
      try {
        data = JSON.parse(text);
      } catch {
        data = undefined;
      }
    }
    return { data, text };
  }
}
