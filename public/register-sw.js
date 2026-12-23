"use strict";
const stockSW = "./sw.js";

/**
 * List of hostnames that are allowed to run serviceworkers on http://
 */
const swAllowedHostnames = ["localhost", "127.0.0.1"];

/**
 * Global util
 * Used in 404.html and index.html
 * Resolves with the newest worker once it is active.
 */
async function registerSW() {
	if (!navigator.serviceWorker) {
		if (
			location.protocol !== "https:" &&
			!swAllowedHostnames.includes(location.hostname)
		)
			throw new Error("Service workers cannot be registered without https.");

		throw new Error("Your browser doesn't support service workers.");
	}

	const registration = await navigator.serviceWorker.register(stockSW, {
		updateViaCache: "none",
	});
	// Make sure a worker left over from an older version has been replaced.
	await registration.update().catch(() => {});
	const worker =
		registration.installing || registration.waiting || registration.active;
	if (worker.state !== "activated") {
		await new Promise((resolve, reject) => {
			worker.addEventListener("statechange", () => {
				if (worker.state === "activated") resolve();
				if (worker.state === "redundant")
					reject(new Error("The service worker failed to install."));
			});
		});
	}
	return worker;
}
