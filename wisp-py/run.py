"""Test copy of the Wisp server, written in Python, to compare with the Node one in src/index.js.

Traffic leaves through Cloudflare WARP, so sites see a Cloudflare address, not Render's.
Set the environment variable WARP=off to connect directly instead.

It keeps the same limits as ours: web ports only, no UDP, no bare IP addresses,
nothing on the server's own network.
"""
import argparse
import asyncio
import logging
import os

import pymasque
from wisp.server import http, net

check = net.validate_hostname


async def web_only(host, port, stream_type):
    if port not in (80, 443):
        raise TypeError("only web ports are allowed")
    if net.is_ip(host.strip("[]")):
        raise TypeError("IP addresses are not allowed")
    return await check(host, port, stream_type)


net.validate_hostname = web_only

USE_WARP = os.environ.get("WARP", "on").lower() != "off"

connect_warp = pymasque.WarpConnection.connect


async def connect_once(self):
    """A page opens many streams at once; without this each would start its own WARP sign-up."""
    if not hasattr(self, "lock"):
        self.lock = asyncio.Lock()
    async with self.lock:
        return await connect_warp(self)


pymasque.WarpConnection.connect = connect_once


async def check_warp():
    """Connect at start-up so the Render log says whether WARP works. No silent direct fallback."""
    net.warp = pymasque.WarpConnection()
    try:
        await asyncio.wait_for(net.warp.connect(), 30)
        print("WARP connected", flush=True)
    except Exception as e:
        print("WARP failed:", type(e).__name__, e, flush=True)

# The server is started here in one process, not through its command line: that starts a second
# process, which on newer Python would not get the limits above.
logging.basicConfig(level=logging.ERROR)


async def main():
    check = asyncio.create_task(check_warp()) if USE_WARP else None
    await http.main(argparse.Namespace(
        host="0.0.0.0", port=os.environ.get("PORT", "6001"), static=None, limits=False,
        proxy="warp" if USE_WARP else None, outbound_iface=None, allow_loopback=False,
        allow_private=False, block_udp=True, block_tcp=False, dns_order="verbatim"))


asyncio.run(main())
