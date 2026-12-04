/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS preload for plain Node */
// Lets plain Node scripts (worker, smoke tests) load server modules that
// `import "server-only"`. Next.js enforces that import inside the app; outside
// Next there is no client bundle, so it is mapped to an empty module here.
const Module = require("node:module");
const original = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request === "server-only") return require.resolve("./empty-module.cjs");
  return original.call(this, request, ...rest);
};
