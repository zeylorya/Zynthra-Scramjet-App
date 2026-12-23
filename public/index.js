"use strict";
const SEARCH_URL = "https://html.duckduckgo.com/html/?q=%s";
const $ = (id) => document.getElementById(id);
const front = $("front");
const view = $("view");
const barAddress = $("bar-address");
const errorText = $("sj-error");
const wispUrl =
	(location.protocol === "https:" ? "wss" : "ws") +
	"://" +
	location.host +
	"/wisp/";

// ---- engines: each returns { element, go(url), current() } ----
async function scramjetView(serviceworker) {
	const controller = new $scramjetController.Controller({
		serviceworker,
		transport: new LibcurlTransport.LibcurlClient({ websocket: wispUrl }),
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

function updateButtons() {
	$("back").disabled = !active || index <= 0;
	$("forward").disabled = !active || index >= stack.length - 1;
	$("refresh").disabled = !active;
	for (const button of document.querySelectorAll("#engines button")) {
		button.setAttribute("aria-pressed", button.dataset.engine === engine);
	}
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
updateButtons();
