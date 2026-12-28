"""Test copy of the Wisp server, written in Python, to compare with the Node one in src/index.js.

It keeps the same limits as ours: web ports only, no UDP, no bare IP addresses,
nothing on the server's own network.
"""
import argparse
import asyncio
import logging
import os

from wisp.server import http, net

check = net.validate_hostname


async def web_only(host, port, stream_type):
    if port not in (80, 443):
        raise TypeError("only web ports are allowed")
    if net.is_ip(host.strip("[]")):
        raise TypeError("IP addresses are not allowed")
    return await check(host, port, stream_type)


net.validate_hostname = web_only

# The server is started here in one process, not through its command line: that starts a second
# process, which on newer Python would not get the limits above.
logging.basicConfig(level=logging.ERROR)
asyncio.run(http.main(argparse.Namespace(
    host="0.0.0.0", port=os.environ.get("PORT", "6001"), static=None, limits=False,
    proxy=None, outbound_iface=None, allow_loopback=False, allow_private=False,
    block_udp=True, block_tcp=False, dns_order="verbatim")))
