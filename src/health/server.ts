import { createServer, type Server } from "node:http";

export function startHealthServer(port: number, checkDatabase: () => Promise<void>): Server {
  const server = createServer(async (request, response) => {
    if ((request.method !== "GET" && request.method !== "HEAD") || request.url !== "/health") {
      const body = JSON.stringify({ status: "not_found" });
      response.writeHead(404, {
        "content-type": "application/json",
        "content-length": Buffer.byteLength(body),
      });
      response.end(request.method === "HEAD" ? undefined : body);
      return;
    }
    let status: number;
    let body: string;
    try {
      await checkDatabase();
      status = 200;
      body = JSON.stringify({ status: "ok", timestamp: new Date().toISOString() });
    } catch {
      status = 503;
      body = JSON.stringify({ status: "unavailable", timestamp: new Date().toISOString() });
    }
    response.writeHead(status, {
      "content-type": "application/json",
      "content-length": Buffer.byteLength(body),
    });
    response.end(request.method === "HEAD" ? undefined : body);
  });
  server.listen(port, "0.0.0.0");
  return server;
}

export function closeHealthServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}
