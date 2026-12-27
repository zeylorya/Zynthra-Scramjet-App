import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "url";
import { hostname } from "node:os";
import { server as wisp, logging } from "@mercuryworkshop/wisp-js/server";
import Fastify from "fastify";
import fastifyStatic from "@fastify/static";

import { scramjetPath } from "@mercuryworkshop/scramjet/path";
import { controllerPath } from "@mercuryworkshop/scramjet-controller/path";
import { createRequire } from "node:module";
import { uvPath } from "@titaniumnetwork-dev/ultraviolet";
import { baremuxPath } from "@mercuryworkshop/bare-mux/node";
import { libcurlPath as uvLibcurlPath } from "libcurl-transport-uv";
import { dirname, join } from "node:path";

const publicPath = fileURLToPath(new URL("../public/", import.meta.url));
const libcurlPath = dirname(
	createRequire(import.meta.url).resolve("@mercuryworkshop/libcurl-transport")
);
const epoxyPath = dirname(
	createRequire(import.meta.url).resolve("@mercuryworkshop/epoxy-transport")
);

// Wisp Configuration: Refer to the documentation at https://www.npmjs.com/package/@mercuryworkshop/wisp-js

logging.set_level(logging.NONE);
Object.assign(wisp.options, {
	port_whitelist: [80, 443],
	allow_udp_streams: false,
	allow_direct_ip: false,
	allow_private_ips: false,
	allow_loopback_ips: false,
	hostname_blacklist: [/example\.com/],
});

const fastify = Fastify({
	serverFactory: (handler) => {
		return createServer()
			.on("request", (req, res) => {
				// No COOP/COEP: neither engine needs them, and they would block
				// Ultraviolet pages and embedding this site inside Zynthra.
				handler(req, res);
			})
			.on("upgrade", (req, socket, head) => {
				if (req.url.endsWith("/wisp/")) wisp.routeRequest(req, socket, head);
				else socket.end();
			});
	},
});

fastify.register(fastifyStatic, {
	root: publicPath,
	decorateReply: true,
});

fastify.register(fastifyStatic, {
	root: scramjetPath,
	prefix: "/scram/",
	decorateReply: false,
});

fastify.register(fastifyStatic, {
	root: libcurlPath,
	prefix: "/libcurl/",
	decorateReply: false,
});

// Second Scramjet transport, on trial: open the page with ?epoxy to use it.
fastify.register(fastifyStatic, {
	root: epoxyPath,
	prefix: "/epoxy/",
	decorateReply: false,
});

fastify.register(fastifyStatic, {
	root: controllerPath,
	prefix: "/controller/",
	decorateReply: false,
});

for (const [root, prefix] of [
	[uvPath, "/uv/"],
	[baremuxPath, "/baremux/"],
	[uvLibcurlPath, "/libcurl-uv/"],
]) {
	fastify.register(fastifyStatic, { root, prefix, decorateReply: false });
}

// Pages proxied by Ultraviolet load this. bare-mux remembers SharedWorker as
// the bundle runs, so a browser without it has to be given the stand-in first.
const uvPageBundle =
	`if (typeof window !== "undefined" && !window.SharedWorker) {
	try { window.SharedWorker = window.parent.SharedWorker; } catch {}
}
` + readFileSync(join(uvPath, "uv.bundle.js"), "utf8");

fastify.get("/uv-bundle.js", (request, reply) =>
	reply.type("application/javascript").send(uvPageBundle)
);

// libcurl-transport 1.5.2 (the Ultraviolet side) opens its session before the
// WASM has loaded, which fails the first request on a slow start. Wait first.
const uvTransportFile = readFileSync(join(uvLibcurlPath, "index.mjs"), "utf8");
const sessionLine = "this.session = new libcurl.HTTPSession({";
if (!uvTransportFile.includes(sessionLine))
	throw new Error("libcurl-transport changed: update the WASM startup fix");
const uvTransport = uvTransportFile.replace(
	sessionLine,
	`if (!libcurl.ready)
      await new Promise((resolve) => libcurl.events.addEventListener("libcurl_load", resolve, { once: true }));
    ${sessionLine}`
);

// Ultraviolet side of the same HEAD fault that public/index.js works around.
const requestLine = "async request(remote, method, body, headers, signal) {";
if (!uvTransport.includes(requestLine))
	throw new Error("libcurl-transport changed: update the HEAD fix");
const uvTransportFixed = uvTransport.replace(
	requestLine,
	`${requestLine}
    if (method === "HEAD") {
      const stop = new AbortController();
      const answer = await this.request(remote, "GET", null, headers, stop.signal);
      stop.abort();
      return { ...answer, body: null };
    }`
);

fastify.get("/libcurl-uv/index.mjs", (request, reply) =>
	reply.type("application/javascript").send(uvTransportFixed)
);

fastify.setNotFoundHandler((res, reply) => {
	return reply.code(404).type("text/html").sendFile("404.html");
});

fastify.server.on("listening", () => {
	const address = fastify.server.address();

	// by default we are listening on 0.0.0.0 (every interface)
	// we just need to list a few
	console.log("Listening on:");
	console.log(`\thttp://localhost:${address.port}`);
	console.log(`\thttp://${hostname()}:${address.port}`);
	console.log(
		`\thttp://${
			address.family === "IPv6" ? `[${address.address}]` : address.address
		}:${address.port}`
	);
});

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

function shutdown() {
	console.log("SIGTERM signal received: closing HTTP server");
	fastify.close();
	process.exit(0);
}

let port = parseInt(process.env.PORT || "");

if (isNaN(port)) port = 8080;

fastify.listen({
	port: port,
	host: "0.0.0.0",
});
