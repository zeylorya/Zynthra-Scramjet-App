"""Test copy of the Wisp server, written in Python, to compare with the Node one in src/index.js.

It keeps the same limits as ours: web ports only, no UDP, no bare IP addresses,
nothing on the server's own network.
"""
import os
import sys

from wisp.server import cli, net

check = net.validate_hostname


async def web_only(host, port, stream_type):
    if port not in (80, 443):
        raise TypeError("only web ports are allowed")
    if net.is_ip(host.strip("[]")):
        raise TypeError("IP addresses are not allowed")
    return await check(host, port, stream_type)


net.validate_hostname = web_only

sys.argv += ["--host", "0.0.0.0", "--port", os.environ.get("PORT", "6001"),
             "--block-udp", "--threads", "1", "--log-level", "error"]
cli.main()
