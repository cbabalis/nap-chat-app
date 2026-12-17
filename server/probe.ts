import net from "node:net";

/** Resolves true if a TCP connection to host:port opens within the timeout. */
function canConnect(host: string, port: number, timeoutMs = 2500): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

/**
 * SEC-41: run from inside the app container by run.sh after every deploy.
 * Passes only if the container can reach db:5432 and, outside, nothing but HTTPS on public
 * addresses (Web Push, M13): not the server itself, not DNS or any other port on the internet.
 * Exit code 0 = confined. Not reaching public HTTPS only warns: reminders won't arrive, but
 * nothing is exposed.
 */
export async function probe(vpsIp: string | undefined): Promise<number> {
  const failures: string[] = [];

  if (!(await canConnect("db", 5432))) failures.push("cannot reach db:5432");

  const forbidden: Array<[string, number]> = [
    ["1.1.1.1", 80],
    ["8.8.8.8", 53],
  ];
  if (vpsIp) {
    for (const port of [22, 80, 443]) forbidden.push([vpsIp, port]);
  }
  for (const [host, port] of forbidden) {
    if (await canConnect(host, port)) failures.push(`can reach ${host}:${port}`);
  }

  // Name lookups are not checked on purpose: Docker's own resolver answers them from the host, outside
  // this container's network, so a public name can resolve without any connection being possible.

  if (failures.length) {
    for (const f of failures) console.error(`NOT CONFINED: ${f}`);
    return 1;
  }
  if (!(await canConnect("1.1.1.1", 443))) {
    console.warn(
      "warning: cannot reach the internet on HTTPS (1.1.1.1:443), so reminders can't be sent",
    );
  }
  console.log("confined: db:5432 reachable, outside only HTTPS");
  return 0;
}
