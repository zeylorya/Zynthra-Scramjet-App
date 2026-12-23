"use strict";
// Chrome on Android may lack SharedWorker, which bare-mux needs. Stand in with
// one ordinary Worker per script URL and hand it a new port for each connection.
(() => {
	if (typeof window.SharedWorker !== "undefined") return;
	const workers = new Map();
	window.SharedWorker = class {
		constructor(url) {
			const href = new URL(url, location.href).href;
			let worker = workers.get(href);
			if (!worker) {
				worker = new Worker(
					"/sharedworker-host.js#" + encodeURIComponent(href)
				);
				worker.addEventListener("error", (e) =>
					console.error("Proxy worker failed:", e.message || href)
				);
				workers.set(href, worker);
			}
			const channel = new MessageChannel();
			worker.postMessage({ sharedWorkerPort: channel.port2 }, [channel.port2]);
			this.port = channel.port1;
		}
		addEventListener() {}
		removeEventListener() {}
	};
})();
