import { createServer } from "node:http";
import { readFileSync } from "node:fs";
createServer((req, res) => {
  if (req.url !== "/") return res.writeHead(404).end();
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(readFileSync("index.html"));
}).listen(4173, "127.0.0.1");
