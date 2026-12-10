// Graceful shutdown handler for SIGTERM and SIGINT.
import type { FastifyInstance } from "fastify";

export interface ShutdownTarget {
  on(event: "SIGTERM" | "SIGINT", listener: () => void): unknown;
  off(event: "SIGTERM" | "SIGINT", listener: () => void): unknown;
}

export interface ShutdownOptions {
  /** Milliseconds to wait for app.close() before forcing exit(1). Default: 10_000. */
  timeoutMs?: number;
  /** Exit function (defaults to process.exit). Injectable for tests. */
  exit?: (code: number) => void;
  /** Signal emitter (defaults to process). Injectable for tests. */
  signals?: ShutdownTarget;
}

export interface ShutdownHandle {
  /** Trigger shutdown programmatically (same path as SIGTERM/SIGINT). */
  trigger: (signal: string) => Promise<void>;
  /** Detach signal listeners (useful in tests). */
  detach: () => void;
}

const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * Registers SIGTERM and SIGINT listeners that call `app.close()` once
 * (stopping new connections, waiting for in-flight requests, and running
 * `onClose` hooks) before exiting 0. Forces exit 1 if closing hangs past
 * `timeoutMs` (default 10 seconds).
 */
export function onShutdown(
  app: Pick<FastifyInstance, "close" | "log">,
  options: ShutdownOptions = {},
): ShutdownHandle {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const exit = options.exit ?? ((code: number) => process.exit(code));
  const signals = options.signals ?? process;

  let closing: Promise<void> | undefined;

  const trigger = (signal: string): Promise<void> => {
    if (closing) return closing;
    app.log.info({ signal }, "shutting down");

    closing = new Promise<void>((resolve) => {
      let settled = false;
      const finish = (code: number) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        exit(code);
        resolve();
      };

      const timer = setTimeout(() => {
        app.log.error({ signal, timeoutMs }, "shutdown timed out; forcing exit");
        finish(1);
      }, timeoutMs);
      timer.unref();

      app
        .close()
        .then(() => {
          finish(0);
        })
        .catch((err: unknown) => {
          app.log.error({ err, signal }, "error during shutdown");
          finish(1);
        });
    });

    return closing;
  };

  const onSigterm = () => {
    void trigger("SIGTERM");
  };
  const onSigint = () => {
    void trigger("SIGINT");
  };

  signals.on("SIGTERM", onSigterm);
  signals.on("SIGINT", onSigint);

  return {
    trigger,
    detach() {
      signals.off("SIGTERM", onSigterm);
      signals.off("SIGINT", onSigint);
    },
  };
}
