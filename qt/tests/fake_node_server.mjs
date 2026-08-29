process.stdout.write(`${JSON.stringify({ event: "server.bootstrap", token: "test-bootstrap-token" })}\n`);
process.stdout.write(`${JSON.stringify({ event: "server.ready", host: "127.0.0.1", port: 9999, serverInstanceId: "inst-1" })}\n`);

setInterval(() => {}, 1000);
