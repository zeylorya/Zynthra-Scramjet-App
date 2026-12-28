"use strict";
const SEARCH_URL = "https://www.google.com/search?q=%s";
const $ = (id) => document.getElementById(id);
const front = $("front");
const view = $("view");
const barAddress = $("bar-address");
const errorText = $("sj-error");
// Traffic goes through our Python Wisp server (wisp-py/), which leaves through Cloudflare
// WARP, so sites see Cloudflare's address rather than Render's.
// ?node uses the old Wisp server in src/index.js; ?public uses InvisiProxy's.
const flags = new URLSearchParams(location.search);
const WARP_WISP = "wss://zynthra-wisp-py.onrender.com/";
const wispUrl = flags.has("public")
	? "wss://invisiproxy.com/wisp/"
	: flags.has("node")
		? (location.protocol === "https:" ? "wss" : "ws") +
			"://" +
			location.host +
			"/wisp/"
		: WARP_WISP;

// A free Render service sleeps when idle. Wake it as the page opens, and let the
// engines wait for it, so the first page does not fail while it starts.
const awake =
	wispUrl === WARP_WISP
		? fetch(WARP_WISP.replace("wss:", "https:"), {
				mode: "no-cors",
				cache: "no-store",
				signal: AbortSignal.timeout(70000),
			}).catch(() => {})
		: Promise.resolve();

// ?epoxy swaps Scramjet's connection library, to compare on sites that fail.
const useEpoxy = new URLSearchParams(location.search).has("epoxy");

// libcurl fails every HEAD request whose answer states a length ("partial file"),
// and games use HEAD to find their split files. Ask with GET and drop the body.
function fixHead(transport) {
	const request = transport.request.bind(transport);
	transport.request = async (remote, method, body, headers, signal) => {
		if (method !== "HEAD") return request(remote, method, body, headers, signal);
		const stop = new AbortController();
		const answer = await request(remote, "GET", null, headers, stop.signal);
		stop.abort();
		return { ...answer, body: null };
	};
	return transport;
}

// ---- engines: each returns { element, go(url), current() } ----
async function scramjetView(serviceworker) {
	await awake;
	const controller = new $scramjetController.Controller({
		serviceworker,
		transport: useEpoxy
			? new EpoxyTransport.default({ wisp: wispUrl })
			: fixHead(new LibcurlTransport.LibcurlClient({ websocket: wispUrl })),
		// Not "/scramjet/": a leftover v1 service worker treats that as proxy traffic.
		config: {
			scramjetPath: "/scram/scramjet.js",
			wasmPath: "/scram/scramjet.wasm",
		},
	});
	await controller.wait();
	const frame = controller.createFrame();
	return {
		element: frame.element,
		go: (url) => frame.go(url),
		current() {
			const path = frame.element.contentWindow.location.pathname;
			if (!path.startsWith(frame.prefix)) return null;
			const { search, hash } = frame.element.contentWindow.location;
			return decodeURIComponent(path.slice(frame.prefix.length)) + search + hash;
		},
	};
}

async function uvView() {
	await awake;
	const connection = new BareMux.BareMuxConnection("/baremux/worker.js");
	await connection.setTransport("/libcurl-uv/index.mjs", [
		{ websocket: wispUrl },
	]);
	const element = document.createElement("iframe");
	return {
		element,
		go(url) {
			element.src = __uv$config.prefix + __uv$config.encodeUrl(url);
		},
		current() {
			const { pathname, search, hash } = element.contentWindow.location;
			if (!pathname.startsWith(__uv$config.prefix)) return null;
			return (
				__uv$config.decodeUrl(pathname.slice(__uv$config.prefix.length) + search) +
				hash
			);
		},
	};
}

// ---- userscripts sent by Zynthra ----
// They run with this site's reach, so only Zynthra's own address may send them.
const SCRIPT_PARENTS = ["https://zynthra-fhk5.onrender.com"];
let scripts = [];
const ran = new WeakSet();
function runScripts(url) {
	let doc, host;
	try {
		doc = active.element.contentDocument;
		host = new URL(url).hostname;
	} catch {
		return;
	}
	if (!doc?.body || ran.has(doc)) return;
	ran.add(doc);
	for (const script of scripts) {
		const site = String(script.site || "").replace(/^www\./, "");
		if (site && host !== site && !host.endsWith(`.${site}`)) continue;
		const tag = doc.createElement("script");
		tag.textContent = `(()=>{${script.code}\n})();`;
		doc.body.appendChild(tag);
		tag.remove();
	}
}

// ---- fill: show only the game, for Zynthra's Full screen button ----
// The largest frame on the page (the game) is stretched over it and everything beside it is hidden.
// Nothing is moved, so the game keeps running, and every changed style is put back afterwards.
let filling = false;
const restyled = new Map();
function restyle(element, styles) {
	if (!restyled.has(element)) restyled.set(element, element.getAttribute("style"));
	for (const [name, value] of Object.entries(styles)) element.style.setProperty(name, value, "important");
}
function unfill() {
	for (const [element, style] of restyled) {
		if (style === null) element.removeAttribute("style");
		else element.setAttribute("style", style);
	}
	restyled.clear();
}
function fill() {
	let doc;
	try {
		doc = active.element.contentDocument;
	} catch {
		return;
	}
	if (!doc?.body) return;
	const area = (element) => element.offsetWidth * element.offsetHeight;
	// once chosen, stay with the same frame
	let game = [...restyled.keys()].find((e) => e.tagName === "IFRAME" && e.isConnected);
	game ??= [...doc.querySelectorAll("iframe")].sort((a, b) => area(b) - area(a))[0];
	if (!game || (!restyled.has(game) && area(game) < 60000)) return;
	restyle(game, {
		position: "fixed", top: "0", left: "0", width: "100vw", height: "100vh",
		"max-width": "none", "max-height": "none", margin: "0", border: "0",
		"z-index": "2147483647", background: "#000", visibility: "visible",
	});
	for (let node = game; node !== doc.body && node.parentElement; node = node.parentElement) {
		for (const other of node.parentElement.children) {
			if (other !== node) restyle(other, { visibility: "hidden" });
		}
		// these would trap a fixed element inside its box
		if (node !== game) {
			restyle(node, {
				transform: "none", filter: "none", perspective: "none", contain: "none",
				"will-change": "auto", "z-index": "2147483647", visibility: "visible", opacity: "1",
			});
		}
	}
	restyle(doc.body, { overflow: "hidden" });
}
setInterval(() => filling && active && fill(), 700);

// ---- keys: Zynthra's own key for getting the cursor back from a game ----
// Key presses stay inside the frame that has focus, so every frame of the page gets a listener.
let unlockKey = "";
const heard = new WeakSet();
function documents(doc, found = []) {
	found.push(doc);
	for (const frame of doc.querySelectorAll("iframe")) {
		try {
			if (frame.contentDocument) documents(frame.contentDocument, found);
		} catch {
			// a frame from another origin cannot be reached
		}
	}
	return found;
}
function listen() {
	let root;
	try {
		root = active.element.contentDocument;
	} catch {
		return;
	}
	if (!root) return;
	for (const doc of documents(root)) {
		if (heard.has(doc)) continue;
		heard.add(doc);
		doc.defaultView?.addEventListener("keydown", (event) => {
			if (!unlockKey || event.key !== unlockKey) return;
			let locked = false;
			for (const d of documents(active.element.contentDocument)) {
				if (d.pointerLockElement) {
					locked = true;
					d.exitPointerLock();
				}
			}
			// the key is only kept from the game when it did free the cursor
			if (locked) {
				event.preventDefault();
				event.stopImmediatePropagation();
			}
		}, true);
	}
}
setInterval(() => unlockKey && active && listen(), 700);

// ---- state ----
let engine = "scramjet";
try {
	if (localStorage.getItem("engine") === "uv") engine = "uv";
} catch {}

const views = {};
let active = null;
let stack = [];
let index = -1;
let pending = false;

// ---- embedded in Zynthra (?embed): Zynthra draws the bar and sends commands ----
const embedded =
	window.parent !== window &&
	new URLSearchParams(location.search).has("embed");
// The parent may be a downloaded file, which has no origin to name, hence "*".
const tell = (message) =>
	embedded && window.parent.postMessage({ zyn: 1, ...message }, "*");

function updateButtons() {
	$("back").disabled = !active || index <= 0;
	$("forward").disabled = !active || index >= stack.length - 1;
	$("refresh").disabled = !active;
	for (const button of document.querySelectorAll("#engines button")) {
		button.setAttribute("aria-pressed", button.dataset.engine === engine);
	}
	tell({
		type: "state",
		url: index < 0 ? "" : stack[index],
		back: !$("back").disabled,
		forward: !$("forward").disabled,
	});
}

async function load(url) {
	errorText.textContent = "";
	try {
		const serviceworker = await registerSW();
		views[engine] ??= await (engine === "uv"
			? uvView()
			: scramjetView(serviceworker));
		active = views[engine];
		if (active.element.parentNode !== view) view.replaceChildren(active.element);
		front.hidden = true;
		view.hidden = false;
		pending = true;
		barAddress.value = url;
		active.go(url);
	} catch (err) {
		errorText.textContent = `Could not start the proxy: ${err.message || err}`;
		tell({ type: "error", message: String(err.message || err) });
		console.error(err);
	}
	updateButtons();
}

// A new page typed in or clicked goes on top of the history.
function visit(url) {
	stack = stack.slice(0, index + 1);
	stack.push(url);
	index = stack.length - 1;
}

async function submit(input) {
	const text = input.value.trim();
	if (!text) return;
	input.blur();
	const url = search(text, SEARCH_URL);
	visit(url);
	await load(url);
}

function goHome() {
	active = null;
	stack = [];
	index = -1;
	view.replaceChildren();
	view.hidden = true;
	front.hidden = false;
	barAddress.value = "";
	$("sj-address").value = "";
	updateButtons();
}

// Follow links clicked inside the page.
setInterval(() => {
	if (!active) return;
	let url;
	try {
		url = active.current();
		if (active.element.contentDocument.readyState !== "complete") return;
	} catch {
		return;
	}
	if (!url) return;
	runScripts(url);
	// Scramjet adds its own "$io" tracking parameter; keep it out of the bar.
	url = url.replace(/([?&])(%24|\$)io=[^&#]*(&|(?=#)|$)/, "$1").replace(/[?&](?=#|$)/, "");
	if (pending) {
		stack[index] = url;
		pending = false;
	} else if (url !== stack[index]) {
		visit(url);
	}
	if (document.activeElement !== barAddress) barAddress.value = url;
	updateButtons();
}, 500);

for (const [form, input] of [
	["sj-form", "sj-address"],
	["bar-form", "bar-address"],
]) {
	$(form).addEventListener("submit", (event) => {
		event.preventDefault();
		submit($(input));
	});
}
$("back").onclick = () => index > 0 && load(stack[--index]);
$("forward").onclick = () => index < stack.length - 1 && load(stack[++index]);
$("refresh").onclick = () => active && load(stack[index]);
$("home").onclick = goHome;
for (const button of document.querySelectorAll("#engines button")) {
	button.onclick = () => {
		engine = button.dataset.engine;
		try {
			localStorage.setItem("engine", engine);
		} catch {}
		updateButtons();
	};
}
view.hidden = true;

if (embedded) {
	document.body.classList.add("embed");
	window.addEventListener("message", (event) => {
		const data = event.data;
		if (event.source !== window.parent || data?.zyn !== 1) return;
		if (data.type === "scripts") {
			if (SCRIPT_PARENTS.includes(event.origin) && Array.isArray(data.scripts)) scripts = data.scripts;
			else if (data.scripts?.length) tell({ type: "scripts-refused" });
		} else if (data.type === "go" && /^https?:\/\//i.test(data.url)) {
			engine = data.engine === "uv" ? "uv" : "scramjet";
			visit(data.url);
			load(data.url);
		} else if (data.type === "keys") {
			unlockKey = String(data.unlock || "");
			if (unlockKey && active) listen();
		} else if (data.type === "fill") {
			filling = !!data.on;
			if (!filling) unfill();
			else if (active) fill();
		} else if (data.type === "back") $("back").click();
		else if (data.type === "forward") $("forward").click();
		else if (data.type === "refresh") $("refresh").click();
	});
	// Without service workers (blocked in this frame) nothing can be proxied.
	if (navigator.serviceWorker) tell({ type: "ready" });
	else tell({ type: "error", message: "This browser blocks the proxy inside another page." });
}
updateButtons();

// Opened in its own tab by Zynthra: #go=<address>&engine=<name>
const asked = new URLSearchParams(location.hash.slice(1));
if (!embedded && /^https?:\/\//i.test(asked.get("go") || "")) {
	engine = asked.get("engine") === "uv" ? "uv" : "scramjet";
	visit(asked.get("go"));
	load(asked.get("go"));
}
