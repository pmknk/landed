// Keeps the event loop alive until a shutdown signal arrives.
const keepAlive = setInterval(() => undefined, 60_000);

function shutdown(signal: NodeJS.Signals): void {
    console.log(`Landed worker received ${signal}, shutting down`);
    clearInterval(keepAlive);
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

console.log('Landed worker started');
