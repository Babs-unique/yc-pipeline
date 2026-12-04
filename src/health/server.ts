import { createServer, type Server } from "node:http";

export function startHealthServer(port: number, checkDatabase: () => Promise<void>): Server {
  const server = createServer(async (request, response) => {
    if (request.method !== "GET" || request.url !== "/health") {
      response.writeHead(404, { "content-type": "application/json" });
      response.end(JSON.stringify({ status: "not_found" }));
      return;
    }
    try {
      await checkDatabase();
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ status: "ok", timestamp: new Date().toISOString() }));
    } catch {
      response.writeHead(503, { "content-type": "application/json" });
      response.end(JSON.stringify({ status: "unavailable", timestamp: new Date().toISOString() }));
    }
  });
  server.listen(port, "0.0.0.0");
  return server;
}

export function closeHealthServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}
