// A free port for a server that a test starts later — never the same one twice in a test process.
//
// Opening port 0 and closing it again only tells which port was free: the system may hand out the same number at the next try. A test
// that needs three ports for one hub then gave two of its servers the same port (Ubuntu CI, 2026-12-17: "did not release the port").
// Another process can still take the port in between; that is rare and fails loudly.
import { createServer, type AddressInfo } from 'node:net';

const given = new Set<number>();

export async function freePort(): Promise<number> {
  for (;;) {
    const s = createServer();
    await new Promise<void>((ok, no) => {
      s.once('error', no);
      s.listen(0, '127.0.0.1', ok);
    });
    const { port } = s.address() as AddressInfo;
    await new Promise<void>((ok) => s.close(() => ok()));
    if (given.has(port)) continue;
    given.add(port);
    return port;
  }
}
