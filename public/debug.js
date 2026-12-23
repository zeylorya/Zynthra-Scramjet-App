"use strict";
// TEMPORARY on-screen diagnostics. To remove: delete this file and its <script> tag in index.html.
(() => {
	// Only shown when the address ends in ?debug
	if (!location.search.includes("debug")) return;
	const lines = [];
	let box, out;
	const started = Date.now();

	function log(text) {
		const secs = ((Date.now() - started) / 1000).toFixed(1);
		lines.push(`${secs}s ${String(text).slice(0, 400)}`);
		if (out) {
			out.textContent = lines.slice(-25).join("\n");
			out.scrollTop = out.scrollHeight;
		}
	}

	const describe = (v) =>
		v instanceof Error ? `${v.name}: ${v.message}` : String(v);

	for (const level of ["error", "warn"]) {
		const original = console[level].bind(console);
		console[level] = (...args) => {
			log(`${level.toUpperCase()} ${args.map(describe).join(" ")}`);
			original(...args);
		};
	}
	window.addEventListener(
		"error",
		(e) =>
			log(
				e.message
					? `ERROR ${e.message}`
					: `FAILED TO LOAD ${e.target?.src || e.target?.href || "?"}`
			),
		true
	);
	window.addEventListener("unhandledrejection", (e) =>
		log(`REJECTED ${describe(e.reason)}`)
	);

	function testWisp() {
		const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/wisp/`;
		const ws = new WebSocket(url);
		let ok = false;
		ws.onmessage = () => {
			ok = true;
			log("Wisp: connected OK");
			ws.close();
		};
		ws.onerror = () => log("Wisp: CONNECTION ERROR");
		ws.onclose = (e) => {
			if (!ok) log(`Wisp: closed before answering (code ${e.code})`);
		};
	}

	// Report what the proxied frame shows whenever it changes.
	let lastFrame = "";
	function watchFrame() {
		const frame = document.getElementById("sj-frame");
		if (!frame) return;
		let state;
		try {
			const doc = frame.contentDocument;
			const trace = doc.querySelector("textarea");
			state = trace
				? `PROXY ERROR PAGE: ${trace.value}`
				: `Frame ${doc.readyState}: "${doc.title}" ${(doc.body?.innerText || "").trim().slice(0, 120)}`;
		} catch (err) {
			state = `Frame unreadable: ${describe(err)}`;
		}
		if (state !== lastFrame) log((lastFrame = state));
	}

	document.addEventListener("DOMContentLoaded", () => {
		box = document.createElement("div");
		box.style.cssText =
			"position:fixed;left:0;right:0;bottom:0;z-index:2147483647;background:#000;color:#0f0;font:11px/1.4 monospace;border-top:2px solid #0f0";
		const button = document.createElement("button");
		button.textContent = "Debug (tap to hide/show)";
		button.style.cssText =
			"width:100%;padding:8px;background:#111;color:#0f0;border:0;font:inherit";
		out = document.createElement("pre");
		out.style.cssText =
			"margin:0;padding:6px;height:35vh;overflow:auto;white-space:pre-wrap;word-break:break-word;text-align:left;font:inherit";
		button.onclick = () => (out.hidden = !out.hidden);
		box.append(button, out);
		document.body.appendChild(box);

		log(`Browser: ${navigator.userAgent}`);
		log(
			`Secure: ${window.isSecureContext}, workers: ${"serviceWorker" in navigator}, isolated: ${window.crossOriginIsolated}`
		);
		if (navigator.serviceWorker) {
			navigator.serviceWorker.ready.then(() => log("Background worker: ready"));
		} else {
			log("Background worker: NOT SUPPORTED in this tab");
		}
		testWisp();
		document
			.getElementById("sj-form")
			?.addEventListener("submit", () => log("Search submitted"));
		setInterval(watchFrame, 1000);
	});
})();
