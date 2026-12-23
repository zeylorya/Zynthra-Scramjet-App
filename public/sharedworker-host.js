"use strict";
// Runs a SharedWorker script inside an ordinary Worker (see sharedworker-shim.js).
self.addEventListener("message", (event) => {
	const port = event.data?.sharedWorkerPort;
	if (port) self.onconnect?.({ ports: [port] });
});
importScripts(decodeURIComponent(location.hash.slice(1)));
