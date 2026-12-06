/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Startup file for shared hosting (cPanel "Setup Node.js App", LiteSpeed,
 * Passenger). The host starts this file and passes the address to listen on
 * in PORT (a port number or a socket path), so it must be used as is.
 * It serves the prebuilt .next folder; it never builds.
 */
const { createServer } = require("node:http");
const next = require("next");

process.env.NODE_ENV = "production";
const port = process.env.PORT || 3000;
const app = next({ dev: false, dir: __dirname });
const handle = app.getRequestHandler();

app
  .prepare()
  .then(() => {
    createServer((req, res) => handle(req, res)).listen(port, () => {
      console.log(`[server] ready on ${port}`);
    });
  })
  .catch((err) => {
    console.error("[server] failed to start", err);
    process.exit(1);
  });
