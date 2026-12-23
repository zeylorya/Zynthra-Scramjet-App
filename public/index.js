"use strict";
/**
 * @type {HTMLFormElement}
 */
const form = document.getElementById("sj-form");
/**
 * @type {HTMLInputElement}
 */
const address = document.getElementById("sj-address");
/**
 * @type {HTMLInputElement}
 */
const searchEngine = document.getElementById("sj-search-engine");
/**
 * @type {HTMLParagraphElement}
 */
const error = document.getElementById("sj-error");
/**
 * @type {HTMLPreElement}
 */
const errorCode = document.getElementById("sj-error-code");

const { Controller } = $scramjetController;

let framePromise;

async function createFrame() {
	const serviceworker = await registerSW();
	const wispUrl =
		(location.protocol === "https:" ? "wss" : "ws") +
		"://" +
		location.host +
		"/wisp/";
	const controller = new Controller({
		serviceworker,
		// Not "/scramjet/": a leftover v1 service worker treats that as proxy traffic.
		config: {
			scramjetPath: "/scram/scramjet.js",
			wasmPath: "/scram/scramjet.wasm",
		},
		transport: new LibcurlTransport.LibcurlClient({ websocket: wispUrl }),
	});
	await controller.wait();
	const frame = controller.createFrame();
	frame.element.id = "sj-frame";
	document.body.appendChild(frame.element);
	return frame;
}

form.addEventListener("submit", async (event) => {
	event.preventDefault();

	try {
		framePromise ??= createFrame();
		const frame = await framePromise;
		frame.go(search(address.value, searchEngine.value));
	} catch (err) {
		framePromise = undefined;
		error.textContent = "Failed to start the proxy.";
		errorCode.textContent = err.toString();
		throw err;
	}
});
