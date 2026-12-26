"""Tiny private Ethernet switch for QEMU socket netdevs on three NATed lab hosts."""

import asyncio, struct, sys

hosts = set(sys.argv[1:4])
hosts.add("127.0.0.1")
links = {}
learned = {}


async def serve(reader, writer):
    ip, _ = writer.get_extra_info("peername")
    if ip not in hosts or ip in links:
        writer.close()
        return
    links[ip] = writer
    print("link up", ip, flush=True)
    try:
        while True:
            header = await reader.readexactly(4)
            (size,) = struct.unpack("!I", header)
            if size > 65536 or size < 14:
                return
            packet = await reader.readexactly(size)
            learned[packet[6:12]] = ip
            peer = learned.get(packet[:6])
            for dst, target in list(links.items()):
                if dst == ip or (peer and peer != dst):
                    continue
                try:
                    target.write(header + packet)
                    await target.drain()
                except ConnectionError:
                    target.close()
    except (asyncio.IncompleteReadError, ConnectionError):
        pass
    finally:
        links.pop(ip, None)
        writer.close()
        print("link down", ip, flush=True)


async def start():
    listeners = [await asyncio.start_server(serve, h, 23461) for h in [sys.argv[3], "127.0.0.1"]]
    await asyncio.gather(*(s.serve_forever() for s in listeners))


asyncio.run(start())
