importScripts(
	"/controller/controller.sw.js",
	"/uv/uv.bundle.js",
	"/uv-config.js",
	"/uv/uv.sw.js"
);

const uv = new UVServiceWorker();

self.addEventListener("fetch", (event) => {
	if ($scramjetController.shouldRoute(event)) {
		event.respondWith($scramjetController.route(event));
	} else if (uv.route(event)) {
		event.respondWith(uv.fetch(event));
	}
});
